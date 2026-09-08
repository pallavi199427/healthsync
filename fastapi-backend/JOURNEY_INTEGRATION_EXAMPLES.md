# Journey Milestone Integration Examples

## Example 1: Medical Test Booking Flow

When user books a medical test via `/api/v1/diagnostics/book`:

```python
from repositories.journey import JourneyRepository

@router.post("/diagnostics/book")
async def book_diagnostic(request: BookDiagnosticRequest, conn: AsyncConnection = Depends(get_db)):
    # 1. Create blood_test record
    blood_test = await DiagnosticsRepository.create_blood_test(
        conn, 
        user_id=request.user_id,
        user_plan_id=request.user_plan_id,
        vendor_name="Thyrocare",
        test_panel=request.tests,
        scheduled_at=datetime.fromisoformat(f"{request.date}T{request.time}"),
        status="order_placed"
    )
    
    # 2. Unlock the medical_diagnostic milestone
    milestone = await JourneyRepository.unlock_milestone(
        conn,
        user_id=request.user_id,
        milestone_key='medical_diagnostic'
    )
    
    # 3. Return booking confirmation with updated milestone
    return {
        "booking": blood_test,
        "milestone": milestone,
        "message": "Test booked! Your medical diagnostic journey has started."
    }
```

## Example 2: Lab Sample Collection Webhook

When lab vendor notifies that sample was collected:

```python
# Webhook from Thyrocare: sample_collected event
@router.post("/webhooks/diagnostics/sample-collected")
async def on_sample_collected(
    event: ThyrocareWebhook,
    conn: AsyncConnection = Depends(get_db)
):
    # 1. Update blood_test status in DB
    blood_test = await DiagnosticsRepository.update_blood_test_status(
        conn,
        blood_test_id=event.blood_test_id,
        status="collected",
        collected_at=datetime.now()
    )
    
    # 2. Update milestone to IN_PROGRESS
    milestone = await JourneyRepository.update_milestone_status(
        conn,
        user_id=blood_test['user_id'],
        milestone_key='medical_diagnostic',
        status='IN_PROGRESS',
        meta={
            'diagnostic': {
                'status': 'pending_results',
                'labName': 'Thyrocare',
                'vendorOrderId': event.vendor_order_id,
                'collectedAt': int(datetime.now().timestamp() * 1000)
            }
        }
    )
    
    # 3. Send notification to user
    await notify_user(
        user_id=blood_test['user_id'],
        title="Sample Collected",
        message="Your blood sample has been collected. Results coming soon.",
        deeplink="app://journey/medical_diagnostic"
    )
    
    return {"status": "updated"}
```

## Example 3: Lab Results Ready Webhook

When lab results are uploaded:

```python
# Webhook from Thyrocare: results_ready event
@router.post("/webhooks/diagnostics/results-ready")
async def on_results_ready(
    event: ThyrocareResultsEvent,
    conn: AsyncConnection = Depends(get_db)
):
    # 1. Create lab_report record
    report = await DiagnosticsRepository.create_lab_report(
        conn,
        blood_test_id=event.blood_test_id,
        user_id=event.user_id,
        report_url=event.report_download_url,
        raw_results=event.parsed_results,
        hba1c=event.results.get('hba1c'),
        fasting_glucose=event.results.get('fasting_glucose'),
        uploaded_at=datetime.now()
    )
    
    # 2. Complete the milestone
    milestone = await JourneyRepository.complete_milestone(
        conn,
        user_id=event.user_id,
        milestone_key='medical_diagnostic'
    )
    
    # 3. Update blood_test status
    await DiagnosticsRepository.update_blood_test_status(
        conn,
        blood_test_id=event.blood_test_id,
        status="completed"
    )
    
    # 4. Check if next milestone should be unlocked
    # (Optional: auto-unlock next milestone or wait for admin)
    await JourneyRepository.unlock_milestone(
        conn,
        user_id=event.user_id,
        milestone_key='logistics'  # Next milestone: hardware shipping
    )
    
    # 5. Send notification + insights
    await notify_user(
        user_id=event.user_id,
        title="Results Ready",
        message=f"Your HbA1c: {event.results.get('hba1c')}% - See full report",
        deeplink="app://reports/lab_reports"
    )
    
    return {"status": "completed", "milestone": milestone}
```

## Example 4: Bootstrap with Journey

Update `/api/v1/bootstrap` endpoint to include journey:

```python
from repositories.journey import JourneyRepository

@router.get("/users/{user_id}/bootstrap")
async def get_bootstrap(user_id: int, conn: AsyncConnection = Depends(get_db)):
    # ... existing bootstrap data ...
    
    # Get journey milestones
    journey_data = await JourneyRepository.get_user_journey(conn, user_id)
    milestones = [JourneyMilestone(**m) for m in journey_data]
    current = await JourneyRepository.get_current_milestone(conn, user_id)
    
    return {
        "journey": {
            "currentMilestoneId": current['milestone_key'] if current else None,
            "milestones": milestones,
            "programName": "Revival 360 Reversal Program"
        },
        "subscription": get_subscription(user_id),
        "services": get_services(user_id),
        # ... other bootstrap data ...
    }
```

## Example 5: Admin Dashboard - Unlock Milestone

Admin unlock a locked milestone (e.g., if there's a delay):

```python
@router.post("/admin/users/{user_id}/journey/{milestone_key}/unlock")
async def admin_unlock_milestone(
    user_id: int = Path(...),
    milestone_key: str = Path(...),
    reason: Optional[str] = None,
    current_user: AdminUser = Depends(verify_admin),
    conn: AsyncConnection = Depends(get_db)
):
    """Admin endpoint to manually unlock a milestone."""
    
    # Audit log
    await AuditRepository.log_action(
        conn,
        admin_id=current_user.id,
        target_user_id=user_id,
        action='milestone_unlock',
        milestone_key=milestone_key,
        reason=reason
    )
    
    # Unlock
    milestone = await JourneyRepository.unlock_milestone(conn, user_id, milestone_key)
    
    # Notify user
    await notify_user(
        user_id=user_id,
        title="Milestone Unlocked",
        message=f"{milestone['title']} is now ready for you!"
    )
    
    return {"milestone": milestone, "auditLog": "recorded"}
```

## Example 6: Frontend Mutation - User Takes Action

User presses "Schedule Now" button on medical_diagnostic card:

```typescript
// Frontend: React mutation
const updateMilestoneStatus = useMutation({
  mutationFn: (params) =>
    fetch(`/api/v1/users/${userId}/journey/medical_diagnostic`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: 'IN_PROGRESS',
        action_taken_at: new Date().toISOString()
      })
    }),
  onSuccess: (updated) => {
    // Update local journey state
    setJourney(prev => ({
      ...prev,
      milestones: prev.milestones.map(m =>
        m.milestone_key === 'medical_diagnostic' ? updated : m
      )
    }));
    // Navigate to diagnostic booking screen
    navigate('/diagnostic-picker');
  }
});

// Call it
updateMilestoneStatus.mutate({});
```

## Example 7: Automated Next-Milestone Logic

Check prerequisites and auto-unlock next milestone:

```python
async def check_and_unlock_next_milestone(
    conn: AsyncConnection,
    user_id: int,
    completed_milestone_key: str
):
    """Auto-unlock next milestone if prerequisites met."""
    
    MILESTONE_CHAIN = [
        ('plan_subscribed', 'welcome_call'),
        ('welcome_call', 'medical_diagnostic'),
        ('medical_diagnostic', 'logistics'),
        ('logistics', 'pairing'),
        ('pairing', 'assessment'),
        ('assessment', 'consultation'),
        ('consultation', 'protocol'),
    ]
    
    for completed, next_ms in MILESTONE_CHAIN:
        if completed == completed_milestone_key:
            # Check if prerequisites are met
            # (e.g., payment confirmed, welcome call scheduled, etc.)
            
            prerequisites_met = await check_prerequisites(
                conn, user_id, next_ms
            )
            
            if prerequisites_met:
                await JourneyRepository.unlock_milestone(
                    conn, user_id, next_ms
                )
                
                await notify_user(
                    user_id=user_id,
                    title="Next Step Ready",
                    message="You're ready for the next phase of your journey!"
                )
            break
```

---

## Status Code Reference

When calling journey endpoints:

| Status | Code | What It Means |
|--------|------|---------------|
| 200 | OK | Milestone fetched/updated successfully |
| 404 | Not Found | User or milestone doesn't exist |
| 422 | Unprocessable Entity | Invalid status transition (e.g., COMPLETED→LOCKED) |
| 409 | Conflict | Milestone already in that state |

---

## Testing the Flow

```bash
# 1. Get bootstrap (should have all milestones as LOCKED)
curl GET http://localhost:8000/api/v1/users/123/bootstrap

# 2. Unlock medical_diagnostic
curl -X POST http://localhost:8000/api/v1/users/123/journey/medical_diagnostic/unlock

# 3. Check status
curl GET http://localhost:8000/api/v1/users/123/journey

# 4. Mark as in-progress with metadata
curl -X PATCH http://localhost:8000/api/v1/users/123/journey/medical_diagnostic \
  -H "Content-Type: application/json" \
  -d '{
    "status": "IN_PROGRESS",
    "meta": {
      "diagnostic": {
        "status": "pending_results",
        "appointmentTs": 1713958200000,
        "labName": "Thyrocare"
      }
    }
  }'

# 5. Complete it
curl -X POST http://localhost:8000/api/v1/users/123/journey/medical_diagnostic/complete
```
