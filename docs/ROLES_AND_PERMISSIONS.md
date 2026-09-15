# Roles and Permissions: Program Admin vs Technical Admin

This document describes what the two staff admin roles — `program_admin` and `technical_admin` — can do in HealthSync, and where that access is enforced in code. It exists because no dedicated permissions reference existed previously; the role model had to be reconstructed from backend route guards and frontend navigation gates.

## Role Model

- Roles are defined as a `Literal` type, `StaffRole`, in [staff.py](../fastapi-backend/src/schemas/staff.py#L8): `"doctor" | "health_coach" | "dha_admin" | "program_admin" | "technical_admin"`.
- Neither `program_admin` nor `technical_admin` can be chosen at self-signup — `SelfSignupRole` ([staff.py:13](../fastapi-backend/src/schemas/staff.py#L13)) only allows `"doctor"` and `"dha_admin"`. The only way to grant either role is `PATCH /staff/{id}/role` ([staff_admin.py:67](../fastapi-backend/src/routes/staff_admin.py#L67)), which itself requires an existing `program_admin`. This makes `program_admin` self-perpetuating and the sole path to creating a `technical_admin` account.
- Backend enforcement is centralized in two dependencies in [deps.py](../fastapi-backend/src/routes/deps.py#L50-L59):
  - `require_program_admin` — rejects any caller whose JWT role isn't `program_admin`.
  - `require_technical_admin` — rejects any caller whose JWT role isn't `technical_admin`.
- Frontend enforcement mirrors this by checking `config.role` to decide which nav items and views to render (primarily in `PatientSelection.tsx`). This is a UX convenience layer only — the backend is the actual enforcement point in every case checked.

## Program Admin

Program Admin is the **operational / patient-support** role. It has no access to system infrastructure or settings.

**Staff management** — [staff_admin.py](../fastapi-backend/src/routes/staff_admin.py)
- List all staff accounts, and list staff pending approval
- Activate or deactivate a staff account
- Change a staff member's role (including promoting someone to `program_admin` or `technical_admin`)
- Reset a staff member's password

**Patient support operations** — [patient_support.py](../fastapi-backend/src/routes/patient_support.py)
- View the cross-patient support queue (unpaid plans, stuck kits, overdue labs, failed payments)
- View a single patient's full support summary (plan, payment, kit, lab, device status)
- Assign or reassign a patient's doctor or DHA
- Create, activate, or expire a patient's plan
- Record a manual/offline payment; request a refund
- Create and update test-kit orders
- Schedule and update welcome calls
- Schedule and update blood tests, and upload lab reports (PDF/image plus manual HbA1c/glucose values)

**Data erasure (DPDP compliance)** — [data_erasure.py](../fastapi-backend/src/routes/data_erasure.py)
- Flag a patient account for erasure (starts a grace period)
- Cancel a pending erasure request
- Force-finalize an erasure immediately, skipping the grace period

**Shared or overlapping access**
- Editing a patient's clinical targets ([users.py:122](../fastapi-backend/src/routes/users.py#L122)) is shared with `dha_admin` — it is not `program_admin`-exclusive.
- Like `technical_admin`, a `program_admin` has blanket read access to any patient's data ([deps.py:215](../fastapi-backend/src/routes/deps.py#L215)), bypassing the normal doctor/DHA assignment restriction, and can bypass the "must have an appointment today" rule when starting a video call ([calls.py:28](../fastapi-backend/src/routes/calls.py#L28)).

**What Program Admin cannot do:** view system health/status, view the audit log, change app settings, or rotate the Google Calendar credential — those are `technical_admin`-only.

**Frontend surface:** "Team" management screen, a "Support Queue" home view, and a "Support" tab on each patient's detail page (`PatientSelection.tsx`, `PatientDetails.tsx`, `PatientSupport.tsx`).

## Technical Admin

Technical Admin is the **systems / infrastructure** role. It has no patient-facing UI at all — no Home, Patients, Alerts, or Analytics navigation.

**System status** — [system_status_admin.py](../fastapi-backend/src/routes/system_status_admin.py#L22)
- View a deep health report: database/Redis/JWT status, food_worker configuration, TURN server configuration, Cognito status, and cron job run history

**Audit log** — [audit_log_admin.py](../fastapi-backend/src/routes/audit_log_admin.py#L22)
- Read-only, paginated/filterable view of the append-only audit log (settings changes, staff signups/logins, erasures, credential rotations, etc.)

**App settings** — [settings_admin.py](../fastapi-backend/src/routes/settings_admin.py)
- View all editable app settings (email/branding, feature flags, payments/storage, AI model config, Cognito config)
- Update a setting (writes to the database, updates the live config, and creates an audit log entry)

**Google Calendar credential** — [google_credentials_admin.py](../fastapi-backend/src/routes/google_credentials_admin.py)
- Check whether a Google service-account credential is configured (status/metadata only — never the raw secret)
- Rotate the credential (validates the JSON, updates the live client cache, logs the rotation)

**Shared or overlapping access**
- Same blanket patient-data read access as `program_admin` ([deps.py:215](../fastapi-backend/src/routes/deps.py#L215)) and the same appointment-check bypass when starting a call ([calls.py:28](../fastapi-backend/src/routes/calls.py#L28)).

**What Technical Admin cannot do:** manage staff accounts, touch the patient support queue, manage plans/payments/kits/labs, or handle data erasure requests — those are `program_admin`-only.

**Frontend surface:** "Status" and "Settings" navigation items only. Settings includes the audit log viewer and Google credential card. No clinical or patient-list views are shown at all.

## Quick Comparison

| Capability | Program Admin | Technical Admin |
|---|---|---|
| Staff accounts (list/activate/role/reset password) | ✅ | ❌ |
| Patient support queue & summaries | ✅ | ❌ |
| Assign doctor/DHA to patient | ✅ | ❌ |
| Patient plans (create/activate/expire) | ✅ | ❌ |
| Payments & refunds | ✅ | ❌ |
| Kit orders, welcome calls, blood tests | ✅ | ❌ |
| Data erasure (DPDP) | ✅ | ❌ |
| Clinical targets editing | ✅ (shared with `dha_admin`) | ❌ |
| System status dashboard | ❌ | ✅ |
| Audit log | ❌ | ✅ |
| App settings | ❌ | ✅ |
| Google Calendar credential rotation | ❌ | ✅ |
| Blanket read access to any patient's data | ✅ | ✅ |
| Bypass appointment check to start a call | ✅ | ✅ |
| Can be granted via self-signup | ❌ | ❌ |
| Can promote a staff member to this role | Only another `program_admin` can | Only a `program_admin` can |

## Notes

- [docs/API_MAP.md](./API_MAP.md) predates all four admin route files referenced above (system-status, audit-log, settings, Google credential) and does not list them — treat this document as the current reference for these roles until that map is refreshed.
- The admin-only frontend components (`SettingsManagement`, `SystemStatusDashboard`, `AuditLogViewer`, `GoogleCredentialCard`) don't independently re-check the role themselves — they rely entirely on the parent navigation gate in `PatientSelection.tsx`. This is safe today because the backend enforces the role regardless of what the frontend renders, but it's worth knowing if navigation is ever restructured.
