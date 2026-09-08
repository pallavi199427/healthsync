# Protocol Generator — Session Summary

## What Was Built

A native React component `ProtocolView.tsx` replacing the old Flask service (`localhost:5001`). It's a 5-step wizard embedded in the dashboard that calls FastAPI directly.

---

## Flow

1. **Load** — `GET /api/external/patient/{id}/reports` → auto-populates all form fields
2. **Baseline** — Tabbed form (demographics, metabolic, lifestyle, medications, supplements, contraindications) — editable
3. **Validate** — `POST /protocol/validate_baseline` — must pass before proceeding
4. **Configure** — program type, duration, calorie deficit, meal count
5. **Generate** — `POST /protocol/generate_complete` → displays results

---

## Key Files

| File | Role |
|------|------|
| `frontend/src/components/ProtocolView.tsx` | Main 5-step wizard component |
| `frontend/src/components/ProtocolView.css` | Styles |
| `frontend/src/components/PatientDetails.tsx` | Renders `<ProtocolView>` when `activePage === 'protocol'` |
| `fastapi-backend/src/routes/protocol.py` | Validate + generate endpoints |
| `fastapi-backend/src/protocol_engines/macro_calculator.py` | Macro calculations |
| `fastapi-backend/src/protocol_engines/weekly_progression.py` | Weekly targets |
| `fastapi-backend/src/protocol_engines/protocol_config.py` | Config (API URLs, defaults) |

---

## Bugs Fixed

### 1. `API_PORT_8000_BASE` pointed to wrong server
- **File**: `protocol_config.py`
- **Problem**: Default was `https://v2api.revival365ai.com:8000` (unreachable in dev) → patient lookups always failed with 500
- **Fix**: Changed default to `http://localhost:8000`

### 2. Form not auto-populating
- **File**: `ProtocolView.tsx` — `useEffect` data load
- **Problem**: `form_data` from API is nested (`form_data.demographics.age`) but code read flat (`fd.age`)
- **Fix**: Destructure nested sections; handle both long and short key names (e.g., `fbg_mgdl` vs `fasting_blood_glucose_mg_dl`)

### 3. Validation failing: "Missing metabolic field: hba1c_pct"
- **Files**: `ProtocolView.tsx` + `routes/protocol.py`
- **Problem**: `undefined` values stripped from JSON (key absent) → backend `in mb` check failed; also backend didn't handle `None` values
- **Fix**: Send `null` instead of `undefined` for empty numerics; updated backend to check `is None`

### 4. Generation 500: `NoneType / float` in macro_calculator
- **File**: `macro_calculator.py` line 155
- **Problem**: `metabolic_baseline["bodyfat_pct"] / 100.0` crashes when `bodyfat_pct` is `None`
- **Fix**:
  ```python
  raw_bf = metabolic_baseline.get("bodyfat_pct")
  if raw_bf is None:
      raw_bf = 32.0 if gender == "female" else 25.0
  body_fat_pct = raw_bf / 100.0
  ```

### 5. Generation 500: `NoneType + float` in weekly_progression
- **File**: `weekly_progression.py` line ~66
- **Problem**: `.get("bodyfat_pct", 32)` does NOT use default when key exists with value `None`
- **Fix**: `metabolic.get("bodyfat_pct") or 32`

### 6. KeyError `tg_mg_dl` in protocol engine
- **File**: `routes/protocol.py` — `generate_complete_protocol_endpoint`
- **Problem**: Frontend sends long names (`triglycerides_mg_dl`, `hdl_cholesterol_mg_dl`, `egfr_ml_min`) but engine expects short names (`tg_mg_dl`, `hdl_mg_dl`, `egfr`)
- **Fix**: Added bidirectional alias normalization + null-safe defaults at the route layer:
  ```python
  _aliases = {
      "triglycerides_mg_dl": "tg_mg_dl",
      "hdl_cholesterol_mg_dl": "hdl_mg_dl",
      "ldl_cholesterol_mg_dl": "ldl_mg_dl",
      "egfr_ml_min": "egfr",
  }
  _defaults = {"tg_mg_dl": 150.0, "hdl_mg_dl": 40.0, "ldl_mg_dl": 100.0, "egfr": 90.0}
  ```

---

## Key Architecture Notes

- **Key naming split**: Protocol engines use short keys internally (`tg_mg_dl`, `hdl_mg_dl`, `egfr`); frontend and external API use long keys (`triglycerides_mg_dl`, etc.). Normalization happens in the route layer.
- **Null vs undefined**: Python `.get(key, default)` does NOT apply default when key exists with `None`. Use `d.get(key) or default` or explicit `if ... is None` check.
- **`form_data` structure**: Response from `/api/external/patient/{id}/reports` is nested — always destructure `form_data.demographics`, `form_data.metabolic`, `form_data.lab_results`, `form_data.lifestyle`, `form_data.body_measurements`.
- **Worker reload**: After backend changes, reload uvicorn with `kill -HUP <pid>` (pid found via `pgrep -f uvicorn`).

---

## Verified Working

Final curl test against `POST /protocol/generate_complete` returned:
```
SUCCESS, keys: ['success', 'protocol', 'weekly_progression', 'generated_at']
```

Frontend rebuilt successfully: `✓ 973 modules transformed. ✓ built in 1.91s`
