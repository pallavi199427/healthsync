import sys
sys.path.insert(0, "/opt/healthsync/fastapi-backend")
import pytest
from src.auth import create_token


@pytest.mark.asyncio
async def test_list_staff(test_client, mock_conn):
    mock_conn.cursor.return_value.__aenter__.return_value.fetchall.return_value = [
        {"id": 1, "email": "a@b.com", "full_name": "A", "role": "program_admin", "is_active": True,
         "email_verified": True, "created_at": "2026-01-01T00:00:00Z"}
    ]
    token = create_token(1, "program_admin")
    resp = await test_client.get("/v1/staff", headers={"Authorization": f"Bearer {token}"})
    print("STATUS", resp.status_code)
    print("BODY", resp.text)
    assert resp.status_code == 200
