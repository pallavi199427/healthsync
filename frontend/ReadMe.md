# Complete UX Specification: Diabetes Monitoring Dashboard
**Version 2.0 - Single Source of Truth for AI-Powered Development**

---

## Executive Summary

This document serves as the complete, definitive specification for building a web-based diabetes monitoring dashboard. It is designed to be given to AI code generation models as a comprehensive context for generating production-ready code. Every design decision, interaction pattern, visual specification, and data structure is explicitly defined to eliminate ambiguity.

**Key Design Philosophy:**
- **Healthcare-First**: Clear visual hierarchy emphasizing critical health data with calm, trustworthy aesthetics
- **Role-Optimized**: Built specifically for health coaches and doctors, not patients
- **Action-Oriented**: Every visualization leads to actionable insights with minimal cognitive load
- **Hierarchical Intelligence**: Progressive disclosure from overview → weekly → daily → event-level detail
- **Zero Ambiguity**: Every measurement, color, timing, and interaction is precisely specified

---

## 1. System Overview & Entry Point

### 1.1 Authentication & Initialization

**Entry Point:**
```javascript
// Dashboard is initialized via external authentication
// Expected entry format:
window.initializeDashboard({
  userId: "USER_12345",
  role: "health_coach", // or "doctor"
  authToken: "Bearer eyJ..."
});

// This triggers:
// 1. API call to fetch patient list for this user
// 2. Load dashboard with patient selection view
// 3. Store session data in memory (NO localStorage)
```

**API Expectations:**
- `GET /api/v1/users/{userId}/patients` - Returns array of patient objects
- `GET /api/v1/patients/{patientId}/data?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD` - Returns full dataset
- Authentication handled externally; all API calls include bearer token in headers

**Session Management:**
- All state stored in React context/hooks (useState, useReducer)
- No browser storage APIs (localStorage/sessionStorage) - NOT SUPPORTED
- Session expires on tab close or explicit logout

### 1.2 Target Users

**Primary Users: Health Coaches & Doctors**
- **Health Coaches**: Monitor 15-50 patients daily, need rapid pattern recognition, focus on lifestyle interventions
- **Doctors**: Review 5-20 patients per session, need clinical-grade precision, focus on medical decisions

**Assumed Competencies:**
- Proficient with diabetes terminology (TIR, AGP, NAUC, etc.)
- Comfortable with data visualization dashboards
- Limited time (avg. 3-5 minutes per patient review)
- Multi-device access (desktop primary, tablet secondary)

**Not Designed For:**
- Patients (different information needs, emotional context)
- Administrative staff (billing, scheduling)
- Technical support (system diagnostics)

---

## 2. Complete Parameter Display Reference

### 2.1 Parameter Hierarchy & Display Logic

```
Level 0: Patient Selection View
├─ Patient Cards (Grid Layout)
   ├─ Name, ID, Age, Last Sync
   └─ Alert Badges (High Priority Indicators)

Level 1: Patient Overview (Initial Load)
├─ Header: Fixed Top Bar
│  ├─ Left: Patient Identity Block
│  ├─ Center: Absolute Metrics (FBS, AGP) - NO DRILL-DOWN
│  └─ Right: Date Selector & Actions
├─ Main Content: Weekly Aggregates (Scrollable)
│  ├─ Primary Metrics (Drillable to Daily)
│  │  ├─ Glucose Dips (Day + Night)
│  │  ├─ Time in Range (TIR/TBR/TAR)
│  │  ├─ Average Glucose
│  │  └─ Meal Spikes
│  └─ Secondary Metrics (Drillable to Daily)
│     ├─ Nocturnal AUC (NAUC)
│     └─ Vital Signs Cluster
└─ Right Sidebar: Weekly Summary Cards

Level 2: Daily Drill-Down (Click Weekly Element)
├─ Header: Breadcrumb Navigation
├─ Main Content: Daily Breakdown
│  ├─ Glucose Curve (24-hour timeline)
│  ├─ Metric Cards (Drillable to Events)
│  └─ Correlation Insights
└─ Comparison: Prior Day vs. Current

Level 3: Event-Level Details (Click Daily Metric)
├─ Expandable Panel (Accordion)
├─ Event Timeline (Hourly Markers)
└─ Contextual Data (HR, BP, Activity)
```

### 2.2 Detailed Parameter Specifications

#### **A. ABSOLUTE METRICS (Level 1 Only - No Drill-Down)**

**1. Fasting Blood Sugar (FBS)**
- **Definition**: Average of all FBS readings over the selected time period (typically 30 days)
- **Display Location**: Header center, left card (120px × 80px)
- **Visual Format**:
  ```
  ┌─────────────────────┐
  │ FBS                 │ ← Label (Roboto 12px, #6C757D)
  │ 95 mg/dL        ↑3% │ ← Value (24px bold) + Trend Arrow
  │ ▓▓▓▓▓░░░░░          │ ← Range indicator bar
  │ Target: 70-100      │ ← Reference range (10px)
  └─────────────────────┘
  ```
- **Color Logic**:
  - Green border (#28A745) if 70-100 mg/dL
  - Yellow border (#FFC107) if 100-126 mg/dL
  - Red border (#DC3545) if ≥126 mg/dL or <70 mg/dL
- **Trend Arrow**: Compares to prior period (same duration)
  - ↑ Red if increase >5%
  - ↓ Green if decrease >5% (and value was high)
  - → Gray if change <5%
- **Tooltip on Hover** (200ms delay):
  ```
  Fasting Blood Sugar Average
  Based on 28 readings over 30 days
  Previous period: 92 mg/dL
  Change: +3 mg/dL (+3.3%)
  ```

**2. Ambulatory Glucose Profile (AGP)**
- **Definition**: Statistical summary showing median glucose, variability (CV%), and percentile ranges
- **Display Location**: Header center, right card (200px × 80px)
- **Visual Format**:
  ```
  ┌────────────────────────────┐
  │ AGP - 30 Day Summary       │
  │ Median: 140 mg/dL          │
  │ Variability: 25% CV        │
  │ ░░░▓▓▓▓▓▓▓░░░            │ ← 10-90th percentile bar
  │ 10th: 95  90th: 185        │
  └────────────────────────────┘
  ```
- **Color Logic**:
  - Variability bar gradient: Green→Yellow→Red based on CV%
    - <20% CV: Green (#28A745)
    - 20-36% CV: Yellow (#FFC107)
    - >36% CV: Red (#DC3545)
- **No Interaction**: Static display, not clickable
- **Calculation Note**: Uses all CGM readings in period, excluding sensor errors

#### **B. DRILLABLE METRICS (Weekly → Daily → Event)**

**3. Glucose Dips**
- **Definition**: Episodes where glucose falls below threshold (default: 70 mg/dL) for ≥15 minutes
- **Threshold Customization**: User-adjustable in settings (50-80 mg/dL range)
- **Day vs. Night Split**:
  - Day: 06:00-22:00
  - Night: 22:00-06:00 (user-adjustable in settings)

**Weekly View (Level 1):**
```
Glucose Dips - Week of Oct 1-7
┌─────────────────────────────────────┐
│     Day    Night    Total           │
│ Mon  ▂(2)   ▃(1)    [3]  ← Clickable│
│ Tue  ▁(1)   ▂(2)    [3]             │
│ Wed  ▃(3)   ▁(1)    [4] ⚠️          │
│ Thu  ▁(0)   ▁(0)    [0]             │
│ Fri  ▂(2)   ▂(2)    [4] ⚠️          │
│ Sat  ▄(4)   ▃(3)    [7] 🚨          │ ← Alert: >5 dips
│ Sun  ▂(1)   ▁(1)    [2]             │
│─────────────────────────────────────│
│ Weekly Total: 23 dips               │
│ Avg per day: 3.3                    │
└─────────────────────────────────────┘
```
- **Interaction**: Click any day row → navigate to Daily View
- **Visual Encoding**:
  - Bar height proportional to count (0-5 scale, 5+ capped)
  - Warning icon (⚠️) if day total >3
  - Alert icon (🚨) if day total >5
- **Chart Type**: D3.js grouped bar chart (horizontal orientation)

**Daily View (Level 2):**
```
Monday, Oct 1 - Glucose Dips Detail
┌─────────────────────────────────────────┐
│ 3 Total Dips (2 Day, 1 Night)           │
│                                         │
│ 24-Hour Glucose Curve:                  │
│ 200─                                    │
│     │     ╱─────╲                       │
│ 150─│    ╱       ╲     ╱────            │
│     │   ╱         ╲   ╱                 │
│ 100─│──╱───────────╲─╱──────────────    │
│     │                X                  │ ← Dip marker
│  50─│               ↓65 mg/dL           │
│     └─────────────────────────────────  │
│     0h  4h  8h  12h  16h  20h  24h      │
│                                         │
│ Click dip markers for event details ↓  │
└─────────────────────────────────────────┘
```
- **Interaction**: Click dip marker (X) → expand Event Panel
- **Chart Type**: D3.js line chart with:
  - Gray threshold line at 70 mg/dL (dashed)
  - Shaded red zone below threshold
  - Interactive markers for dip events

**Event View (Level 3):**
```
Dip Event: 3:15 AM
┌─────────────────────────────────────────┐
│ Glucose: 65 mg/dL                       │
│ Duration: 22 minutes (02:53-03:15)      │
│ Nadir: 62 mg/dL at 03:08 AM             │
│                                         │
│ Contextual Data:                        │
│ • Heart Rate: 58 bpm (sleeping)         │
│ • Activity: No movement detected        │
│ • Last Meal: 8:45 PM (6.5 hrs prior)    │
│ • Insulin: 12u Lantus at 10:00 PM       │
│                                         │
│ Recovery: Glucose ↑ to 85 mg/dL by 4:00 │
└─────────────────────────────────────────┘
```
- **Display**: Inline expandable accordion (300px max height, scrollable)
- **Animation**: 200ms slide-down with fade-in

**4. Time in Range (TIR/TBR/TAR)**
- **Definitions**:
  - TIR: 70-180 mg/dL (target: ≥70%)
  - TBR: <70 mg/dL (target: <4%)
  - TAR: >180 mg/dL (target: <25%)
- **Customizable Ranges**: Settings allow adjustment (e.g., 70-140 for tighter control)

**Weekly View:**
```
Time in Range - Week of Oct 1-7
┌─────────────────────────────────────────┐
│      TBR    TIR     TAR                 │
│ Mon  [5%]  [68%]   [27%]  ⚠️            │
│ Tue  [3%]  [72%]   [25%]  ✓            │
│ Wed  [2%]  [75%]   [23%]  ✓            │
│      └─▓▓▓▓▓▓▓▓▓▓▓▓▓▓┘                 │ ← Stacked bar
│           ↑ Click to drill down         │
└─────────────────────────────────────────┘
```
- **Visual**: Stacked horizontal bar chart (D3.js)
  - Red (#DC3545) for TBR
  - Green (#28A745) for TIR
  - Orange (#FF6B35) for TAR
- **Width**: Each bar 100% width, segments proportional to percentages

**Daily View:**
```
Monday, Oct 1 - Time in Range Detail
┌─────────────────────────────────────────┐
│ TBR: 5% (1.2 hours)    [2 episodes] ←Click
│ TIR: 68% (16.3 hours)  [Majority]       │
│ TAR: 27% (6.5 hours)   [4 episodes] ←Click
│                                         │
│ Hourly Breakdown:                       │
│ 00:00 ▓▓▓░░░░▓▓▓▓▓▓░░░▓▓▓▓▓▓          │
│ 12:00 ░░░▓▓▓▓▓▓▓░░░░░▓▓▓▓▓▓░░        │
│       └─0h─────12h───────24h           │
│                                         │
│ Legend: ░ Below | ▓ In Range | ▓ Above │
└─────────────────────────────────────────┘
```

**Event View:**
```
TAR Episode: 2:30 PM - 4:15 PM
┌─────────────────────────────────────────┐
│ Duration: 1h 45min                      │
│ Peak: 235 mg/dL at 3:20 PM              │
│ Average during episode: 210 mg/dL       │
│                                         │
│ Possible Causes:                        │
│ • Meal logged: Lunch at 1:15 PM         │
│ • Carbs: 65g (estimated)                │
│ • Insulin: 4u rapid (may be insufficient)│
│ • Activity: Sedentary (desk work)       │
└─────────────────────────────────────────┘
```

**5. Average Glucose**
- **Definition**: Mean of all CGM readings for the period
- **Display**: Simple metric card with trend

**Weekly View:**
```
┌────────────────────┐
│ Avg Glucose        │
│ 152 mg/dL    ↓2%   │
│ Target: <154       │
└────────────────────┘
```

**Daily View:**
```
Monday, Oct 1
┌────────────────────────────────┐
│ Daily Avg: 148 mg/dL           │
│ Range: 62-235 mg/dL            │
│ Std Dev: 42 mg/dL              │
│                                │
│ Hourly Averages:               │
│ Overnight (0-6h): 135 mg/dL    │
│ Morning (6-12h): 158 mg/dL     │
│ Afternoon (12-18h): 165 mg/dL  │
│ Evening (18-24h): 142 mg/dL    │
└────────────────────────────────┘
```

**6. Meal Spikes**
- **Definition**: Peak glucose increase within 2 hours post-meal
- **Calculation**: (Peak glucose in 2h window) - (Pre-meal baseline)
- **Threshold**: Spike considered significant if >50 mg/dL

**Weekly View:**
```
Meal Spikes - Week Avg
┌────────────────────────────┐
│ Avg Spike: 58 mg/dL  ⚠️    │
│ Breakfast: 52 mg/dL        │
│ Lunch: 71 mg/dL ⚠️         │
│ Dinner: 51 mg/dL           │
│ Snacks: 42 mg/dL           │
└────────────────────────────┘
```

**Daily View:**
```
Monday, Oct 1 - Meal Analysis
┌─────────────────────────────────────┐
│ Breakfast (8:15 AM)                 │
│ Pre-meal: 105 → Peak: 162 (9:45 AM) │
│ Spike: +57 mg/dL                    │
│ Logged: Oatmeal, banana (45g carbs) │
│ Insulin: 3u rapid at 8:15 AM        │
│ Click for glucose curve →           │
└─────────────────────────────────────┘
```

**Event View:** Shows 4-hour glucose curve around meal with annotations

**7. Nocturnal Area Under Curve (NAUC)**
- **Definition**: Integral of glucose values during night hours (22:00-06:00)
- **Units**: mg/dL × hours (integrated area)
- **Clinical Significance**: Higher NAUC indicates elevated nighttime glucose exposure

**Weekly View:**
```
┌─────────────────────────┐
│ NAUC - Weekly Avg       │
│ 1,185 mg·h/dL           │
│ Target: <1,080          │
│ Status: Slightly High ⚠️ │
└─────────────────────────┘
```

**Daily View:**
```
Monday Night (10 PM - 6 AM)
┌──────────────────────────────┐
│ NAUC: 1,240 mg·h/dL          │
│ Avg Glucose: 155 mg/dL       │
│                              │
│ Overnight Curve:             │
│ 200─                         │
│     │  ╱────╲                │
│ 150─│─╱──────╲───────        │
│     │                        │
│ 100─│────────────────────    │
│     └──────────────────      │
│     22h 0h  2h  4h  6h       │
│                              │
│ Patterns: Gradual rise 2-6 AM│
└──────────────────────────────┘
```

**8. Vital Signs (Blood Pressure, Heart Rate, Body Temp, SpO2)**
- **Data Source**: Integrated from fitness bands/smartwatches
- **Display**: Right sidebar panel with circular gauges

**Weekly View (Right Sidebar):**
```
Vital Signs - Week Averages
┌─────────────────────────────┐
│  Blood Pressure             │
│      ╱─────╲                │
│     │  122  │ Systolic      │
│     │  ────  │               │
│     │   78  │ Diastolic     │
│      ╲─────╱                │
│  Status: Normal ✓           │
│                             │
│  Heart Rate                 │
│      ◯───────◐             │
│      72 bpm                 │
│  Resting: 68 | Max: 145     │
│                             │
│  Body Temperature           │
│      ║▓▓▓▓▓░░░║            │
│      98.4°F                 │
│  Range: 97.8-98.9°F         │
│                             │
│  SpO2 (Blood Oxygen)        │
│      ◉ 98%                  │
│  Status: Excellent ✓        │
└─────────────────────────────┘
```

**Daily View:** Expands to show hourly trends with mini-line charts

**Event View:** Shows vitals at exact event timestamp (e.g., during a dip)

---

## 3. Visual Design System

### 3.1 Color Palette (Healthcare-Optimized)

**Primary Colors:**
```css
--primary-blue: #007BFF;      /* Interactive elements, CTAs */
--primary-dark: #0056B3;      /* Hover states */
--primary-light: #CCE5FF;     /* Backgrounds, accents */
```

**Semantic Health Colors:**
```css
--health-optimal: #28A745;    /* In-range, good values */
--health-warning: #FFC107;    /* Borderline values */
--health-critical: #DC3545;   /* Out-of-range, alerts */
--health-severe: #A71D2A;     /* Severe hypoglycemia (<54 mg/dL) */
```

**Range-Specific Colors:**
```css
--glucose-low: #DC3545;       /* TBR, hypoglycemia */
--glucose-normal: #28A745;    /* TIR, target range */
--glucose-high: #FF6B35;      /* TAR, hyperglycemia */
```

**Neutral Palette:**
```css
--gray-900: #212529;          /* Primary text */
--gray-700: #495057;          /* Secondary text */
--gray-500: #6C757D;          /* Tertiary text, labels */
--gray-300: #DEE2E6;          /* Borders, dividers */
--gray-100: #F8F9FA;          /* Backgrounds */
--white: #FFFFFF;             /* Cards, panels */
```

**Chart & Data Viz:**
```css
--chart-line: #007BFF;        /* Primary data series */
--chart-line-2: #6610F2;      /* Secondary series */
--chart-area: rgba(0,123,255,0.1);  /* Fill under curves */
--chart-grid: #E9ECEF;        /* Grid lines */
--chart-threshold: #FFC107;   /* Warning thresholds */
```

### 3.2 Typography

**Font Stack:**
```css
--font-primary: 'Inter', 'Roboto', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
--font-mono: 'Roboto Mono', 'Courier New', monospace; /* For metric values */
```

**Type Scale:**
```css
--text-xs: 10px;   /* Footnotes, micro-labels */
--text-sm: 12px;   /* Secondary labels, captions */
--text-base: 14px; /* Body text, default */
--text-lg: 16px;   /* Emphasized text */
--text-xl: 18px;   /* Section headings */
--text-2xl: 24px;  /* Page titles */
--text-3xl: 32px;  /* Large metric displays */
--text-4xl: 48px;  /* Hero numbers (e.g., FBS value) */
```

**Font Weights:**
```css
--weight-normal: 400;
--weight-medium: 500;  /* Labels, buttons */
--weight-semibold: 600; /* Subheadings */
--weight-bold: 700;    /* Headings, emphasis */
```

**Line Heights:**
```css
--leading-tight: 1.2;  /* Large metrics */
--leading-normal: 1.5; /* Body text */
--leading-relaxed: 1.75; /* Long-form content */
```

### 3.3 Spacing System (8px Grid)

```css
--space-1: 4px;
--space-2: 8px;
--space-3: 12px;
--space-4: 16px;   /* Default padding */
--space-5: 20px;
--space-6: 24px;   /* Default margin */
--space-8: 32px;
--space-10: 40px;
--space-12: 48px;
--space-16: 64px;  /* Section spacing */
```

### 3.4 Border Radius

```css
--radius-sm: 4px;   /* Small elements, chips */
--radius-md: 8px;   /* Cards, buttons */
--radius-lg: 12px;  /* Modals, panels */
--radius-xl: 16px;  /* Major containers */
--radius-full: 9999px; /* Circular elements */
```

### 3.5 Shadows (Depth Hierarchy)

```css
--shadow-sm: 0 1px 2px rgba(0,0,0,0.05);
--shadow-md: 0 4px 6px rgba(0,0,0,0.07);
--shadow-lg: 0 10px 15px rgba(0,0,0,0.1);
--shadow-xl: 0 20px 25px rgba(0,0,0,0.15);
```

### 3.6 Animation Timings

```css
--timing-fast: 100ms;    /* Hover states */
--timing-base: 200ms;    /* Standard transitions */
--timing-slow: 300ms;    /* Panel expansions */
--timing-slower: 500ms;  /* Page transitions */

--easing-standard: cubic-bezier(0.4, 0, 0.2, 1);
--easing-decelerate: cubic-bezier(0, 0, 0.2, 1);
--easing-accelerate: cubic-bezier(0.4, 0, 1, 1);
```

---

## 4. Layout Architecture

### 4.1 Responsive Grid System

**Breakpoints:**
```css
--breakpoint-mobile: 320px;
--breakpoint-tablet: 768px;
--breakpoint-desktop: 1200px;
--breakpoint-wide: 1600px;
```

**Grid Configuration:**
```
Desktop (>1200px): 12-column grid, 16px gutters
├─ Sidebar: 3 columns (25%)
├─ Main Content: 6 columns (50%)
└─ Right Panel: 3 columns (25%)

Tablet (768-1200px): 8-column grid, 12px gutters
├─ Main Content: 6 columns (75%)
└─ Sidebar/Panel: 2 columns (25%) - Collapsible

Mobile (<768px): Single column, 8px gutters
└─ Stacked layout, full-width components
```

### 4.2 Page Structure

```html
<!-- Semantic HTML Structure -->
<div class="dashboard-container">
  
  <!-- Fixed Header: 64px height -->
  <header class="dashboard-header">
    <div class="patient-info"><!-- Left: Patient details --></div>
    <div class="absolute-metrics"><!-- Center: FBS, AGP --></div>
    <div class="actions-toolbar"><!-- Right: Date, Export, Settings --></div>
  </header>

  <!-- Main Layout: Flexbox, 100vh - 64px -->
  <div class="dashboard-main">
    
    <!-- Left Sidebar: Optional, toggleable on mobile -->
    <aside class="sidebar-left">
      <!-- Patient list, filters (in multi-patient mode) -->
    </aside>

    <!-- Primary Content Area: Scrollable -->
    <main class="content-area">
      <!-- Weekly Overview OR Daily Drill-Down -->
      <section class="metrics-overview">
        <!-- D3 charts, metric cards -->
      </section>
    </main>

    <!-- Right Sidebar: Vitals, summary -->
    <aside class="sidebar-right">
      <!-- Vital signs gauges -->
    </aside>

  </div>

</div>
```

### 4.3 Component Hierarchy

**Level 1: Patient Overview (Default State)**
```
Header (Fixed, 64px)
├─ Back Button (if multi-patient) [16px from edges]
├─ Patient Identity [Left-aligned]
│  ├─ Name (18px bold)
│  ├─ ID, Age (12px gray)
│  └─ Last Sync (10px gray, italic)
├─ Absolute Metrics [Center, 320px total width]
│  ├─ FBS Card (120px)
│  └─ AGP Card (200px)
└─ Toolbar [Right-aligned]
   ├─ Date Range Picker
   ├─ Export Menu (CSV/PDF)
   └─ Settings Icon

Main Content (Scrollable)
├─ Weekly Metrics Section
│  ├─ Dips Chart (400px × 200px)
│  ├─ TIR Stacked Bar (100% width × 150px)
│  ├─ Avg Glucose Card (200px × 100px)
│  ├─ Meal Spikes Card (200px × 100px)
│  └─ NAUC Card (200px × 100px)
└─ [Space for drill-down overlay]

Right Sidebar (300px width)
└─ Vital Signs Panel
   ├─ BP Gauge (150px diameter)
   ├─ HR Gauge (150px diameter)
   ├─ Temp Gauge (150px diameter)
   └─ SpO2 Gauge (150px diameter)
```

**Level 2: Daily Drill-Down (Overlay State)**
```
[Dims background to 50% opacity]
[Slides in from right with 300ms ease-out]

Daily Panel (80% viewport width, 100% height)
├─ Panel Header
│  ├─ Back Button (←) [16px from top-left]
│  ├─ Breadcrumb: "Week Oct 1-7 > Monday Oct 1"
│  └─ Close (×) [16px from top-right]
├─ Daily Overview Cards
│  ├─ Date, Day Summary
│  ├─ Quick Stats (Total dips, TIR%, Avg glucose)
│  └─ Comparison to prior day
├─ Main Chart Area
│  ├─ 24-Hour Glucose Curve (D3 line chart)
│  │  ├─ Interactive markers for events
│  │  ├─ Shaded regions (meals, sleep, exercise)
│  │  └─ Hover tooltips with exact values
│  └─ Secondary Charts (stacked below)
│     ├─ Hourly TIR breakdown
│     └─ Meal spike overlay
└─ Event List Sidebar (300px, scrollable)
   └─ Chronological events with expand/collapse
```

**Level 3: Event-Level Details (Inline Expansion)**
```
[Expands within Daily Panel, no new navigation]

Event Accordion (300px max-height, scrollable)
├─ Event Header (Always visible)
│  ├─ Event Type Icon (Dip/Spike/Meal)
│  ├─ Timestamp (HH:MM AM/PM)
│  ├─ Primary Value (e.g., "65 mg/dL")
│  └─ Expand/Collapse Chevron
└─ Event Details (Revealed on click)
   ├─ Timeline Visualization (Mini 4-hour window)
   ├─ Contextual Data Table
   │  ├─ Duration
   │  ├─ Nadir/Peak
   │  ├─ Associated vitals (HR, BP, Activity)
   │  ├─ Logged food/insulin
   │  └─ Notes from patient/coach
   └─ Action Buttons
      ├─ Add Note
      └─ Flag for Review
```

---

## 5. Interaction Patterns & Microinteractions

### 5.1 Navigation Flow

**Primary Navigation:**
```javascript
// Navigation state machine
const NavigationStates = {
  PATIENT_LIST: 'patient_list',      // Multi-patient view
  WEEKLY_OVERVIEW: 'weekly_overview', // Default patient view
  DAILY_DRILLDOWN: 'daily_drilldown', // Day-specific detail
  EVENT_DETAIL: 'event_detail'        // Event expansion (inline)
};

// Transition rules
PATIENT_LIST → WEEKLY_OVERVIEW: Click patient card
WEEKLY_OVERVIEW → DAILY_DRILLDOWN: Click any weekly metric element
DAILY_DRILLDOWN → WEEKLY_OVERVIEW: Click back button OR breadcrumb
DAILY_DRILLDOWN → EVENT_DETAIL: Click event marker (inline expand)
EVENT_DETAIL → DAILY_DRILLDOWN: Click collapse OR outside panel
```

**Back Button Behavior:**
```css
/* Fixed position back button */
.back-button {
  position: fixed;
  top: 16px;
  left: 16px;
  z-index: 100;
  
  /* Styling */
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  background: var(--white);
  border: 1px solid var(--gray-300);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  
  /* Interaction */
  cursor: pointer;
  transition: all var(--timing-base) var(--easing-standard);
}

.back-button:hover {
  background: var(--gray-100);
  box-shadow: var(--shadow-md);
  transform: translateX(-2px);
}

.back-button:active {
  transform: translateX(-4px);
}
```

```html
<!-- Dynamic back button label -->
<button class="back-button" onclick="navigateBack()">
  <svg><!-- Left arrow icon --></svg>
  <span id="back-label"><!-- Dynamically set: "Back to Week" or "Back to Patients" --></span>
</button>
```

### 5.2 Click Interactions

**Drillable Elements (Weekly → Daily):**
```javascript
// All weekly metric elements are clickable
// Visual affordance: Hover effects

const drillableElements = [
  '.dips-chart .day-bar',
  '.tir-chart .day-segment',
  '.avg-glucose-card',
  '.meal-spikes-card',
  '.nauc-card'
];

// Hover state (100ms delay)
element.addEventListener('mouseenter', () => {
  element.style.transform = 'scale(1.02)';
  element.style.boxShadow = 'var(--shadow-md)';
  element.style.cursor = 'pointer';
  
  // Show tooltip after 200ms
  setTimeout(() => showTooltip(element), 200);
});

// Click handler
element.addEventListener('click', (event) => {
  const dayData = event.target.dataset.day; // e.g., "2025-10-01"
  
  // 1. Store current state
  storeNavigationState('weekly_overview');
  
  // 2. Fetch daily data
  fetchDailyData(patientId, dayData);
  
  // 3. Transition to daily view (300ms fade + slide)
  transitionToDailyView(dayData);
});
```

**Event Expansion (Daily → Event):**
```javascript
// Event markers in daily view
const eventMarker = document.querySelector('.event-marker');

eventMarker.addEventListener('click', (event) => {
  const eventId = event.target.dataset.eventId;
  const accordionPanel = document.querySelector(`#event-${eventId}`);
  
  // Toggle accordion
  if (accordionPanel.classList.contains('expanded')) {
    // Collapse
    accordionPanel.style.maxHeight = '0px';
    accordionPanel.classList.remove('expanded');
  } else {
    // Collapse others first
    document.querySelectorAll('.event-accordion.expanded').forEach(panel => {
      panel.style.maxHeight = '0px';
      panel.classList.remove('expanded');
    });
    
    // Expand this one
    accordionPanel.style.maxHeight = accordionPanel.scrollHeight + 'px';
    accordionPanel.classList.add('expanded');
    
    // Scroll into view
    accordionPanel.scrollIntoView({ 
      behavior: 'smooth', 
      block: 'nearest' 
    });
  }
});
```

### 5.3 Hover States & Tooltips

**Tooltip System:**
```javascript
// Tooltip configuration
const tooltipConfig = {
  delay: 200,           // ms before showing
  offset: 10,           // px from cursor
  maxWidth: 300,        // px
  backgroundColor: 'rgba(33, 37, 41, 0.95)',
  textColor: '#FFFFFF',
  fontSize: '12px',
  padding: '8px 12px',
  borderRadius: '6px',
  zIndex: 1000
};

// Tooltip content generator
function generateTooltip(element) {
  const type = element.dataset.tooltipType;
  
  switch(type) {
    case 'fbs':
      return `
        <strong>Fasting Blood Sugar</strong><br>
        Average of ${element.dataset.count} readings<br>
        Period: ${element.dataset.period}<br>
        Previous: ${element.dataset.previous} mg/dL<br>
        Change: ${element.dataset.change}
      `;
    
    case 'dip-marker':
      return `
        <strong>Glucose Dip</strong><br>
        ${element.dataset.time}: ${element.dataset.value} mg/dL<br>
        Duration: ${element.dataset.duration}<br>
        Click for details
      `;
    
    // ... more cases
  }
}

// Tooltip positioning (follows cursor)
function positionTooltip(tooltip, mouseEvent) {
  const x = mouseEvent.clientX + tooltipConfig.offset;
  const y = mouseEvent.clientY + tooltipConfig.offset;
  
  // Boundary detection
  const tooltipRect = tooltip.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  
  // Adjust if would overflow viewport
  const finalX = (x + tooltipRect.width > viewportWidth) 
    ? x - tooltipRect.width - (tooltipConfig.offset * 2)
    : x;
  
  const finalY = (y + tooltipRect.height > viewportHeight)
    ? y - tooltipRect.height - (tooltipConfig.offset * 2)
    : y;
  
  tooltip.style.left = `${finalX}px`;
  tooltip.style.top = `${finalY}px`;
}
```

### 5.4 Loading & Error States

**Loading Indicators:**
```html
<!-- Skeleton loader for metric cards -->
<div class="metric-card skeleton-loading">
  <div class="skeleton-title"></div>
  <div class="skeleton-value"></div>
  <div class="skeleton-chart"></div>
</div>

<!-- Spinner for data fetches -->
<div class="loading-spinner">
  <svg class="spinner" viewBox="0 0 50 50">
    <circle cx="25" cy="25" r="20" fill="none" 
            stroke="var(--primary-blue)" stroke-width="4"/>
  </svg>
  <p>Loading patient data...</p>
</div>
```

```css
/* Skeleton animation */
@keyframes skeleton-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.4; }
}

.skeleton-loading > div {
  background: var(--gray-200);
  border-radius: var(--radius-sm);
  animation: skeleton-pulse 1.5s ease-in-out infinite;
}

/* Spinner animation */
@keyframes rotate {
  to { transform: rotate(360deg); }
}

@keyframes dash {
  0% { stroke-dasharray: 1, 150; stroke-dashoffset: 0; }
  50% { stroke-dasharray: 90, 150; stroke-dashoffset: -35; }
  100% { stroke-dasharray: 90, 150; stroke-dashoffset: -124; }
}

.spinner {
  animation: rotate 2s linear infinite;
}

.spinner circle {
  animation: dash 1.5s ease-in-out infinite;
}
```

**Error States:**
```html
<!-- Error banner -->
<div class="error-banner" role="alert">
  <svg class="error-icon"><!-- Alert triangle --></svg>
  <div class="error-content">
    <h3>Unable to Load Data</h3>
    <p>Could not connect to the server. Please check your connection.</p>
  </div>
  <button class="retry-button">Retry</button>
  <button class="dismiss-button">×</button>
</div>

<!-- Empty state -->
<div class="empty-state">
  <svg class="empty-icon"><!-- No data illustration --></svg>
  <h3>No Data Available</h3>
  <p>This patient hasn't synced their device in the selected period.</p>
  <p class="help-text">Last sync: 3 days ago</p>
</div>
```

### 5.5 Animations & Transitions

**Page Transitions:**
```css
/* Weekly to Daily transition */
.daily-panel-enter {
  opacity: 0;
  transform: translateX(100%);
}

.daily-panel-enter-active {
  opacity: 1;
  transform: translateX(0);
  transition: all 300ms var(--easing-decelerate);
}

.daily-panel-exit {
  opacity: 1;
  transform: translateX(0);
}

.daily-panel-exit-active {
  opacity: 0;
  transform: translateX(100%);
  transition: all 200ms var(--easing-accelerate);
}

/* Background dimming */
.background-dim {
  background: rgba(0, 0, 0, 0.5);
  backdrop-filter: blur(4px);
  transition: all 300ms ease;
}
```

**Chart Animations (D3.js):**
```javascript
// Bar chart enter animation
barChart.selectAll('.bar')
  .data(data)
  .enter()
  .append('rect')
  .attr('class', 'bar')
  .attr('x', d => xScale(d.day))
  .attr('width', xScale.bandwidth())
  .attr('y', height) // Start from bottom
  .attr('height', 0) // Start with 0 height
  .transition()
  .duration(500)
  .ease(d3.easeCubicOut)
  .attr('y', d => yScale(d.value))
  .attr('height', d => height - yScale(d.value));

// Line chart draw animation
const path = lineChart.append('path')
  .datum(data)
  .attr('class', 'glucose-line')
  .attr('d', line);

const pathLength = path.node().getTotalLength();

path.attr('stroke-dasharray', `${pathLength} ${pathLength}`)
  .attr('stroke-dashoffset', pathLength)
  .transition()
  .duration(1000)
  .ease(d3.easeLinear)
  .attr('stroke-dashoffset', 0);
```

---

## 6. D3.js Chart Specifications

### 6.1 Glucose Dips Chart (Weekly View)

```javascript
// Chart dimensions
const chartConfig = {
  width: 400,
  height: 200,
  margin: { top: 20, right: 20, bottom: 40, left: 50 }
};

const innerWidth = chartConfig.width - chartConfig.margin.left - chartConfig.margin.right;
const innerHeight = chartConfig.height - chartConfig.margin.top - chartConfig.margin.bottom;

// Data structure
const weeklyDipsData = [
  { day: 'Mon', dayDips: 2, nightDips: 1, total: 3 },
  { day: 'Tue', dayDips: 1, nightDips: 2, total: 3 },
  // ... rest of week
];

// Scales
const xScale = d3.scaleBand()
  .domain(weeklyDipsData.map(d => d.day))
  .range([0, innerWidth])
  .padding(0.2);

const yScale = d3.scaleLinear()
  .domain([0, d3.max(weeklyDipsData, d => d.total)])
  .nice()
  .range([innerHeight, 0]);

// Create SVG
const svg = d3.select('#dips-chart')
  .append('svg')
  .attr('width', chartConfig.width)
  .attr('height', chartConfig.height)
  .attr('role', 'img')
  .attr('aria-label', 'Weekly glucose dips chart');

const g = svg.append('g')
  .attr('transform', `translate(${chartConfig.margin.left},${chartConfig.margin.top})`);

// Draw grouped bars
const dayBars = g.selectAll('.day-bar')
  .data(weeklyDipsData)
  .enter()
  .append('rect')
  .attr('class', 'day-bar clickable')
  .attr('x', d => xScale(d.day))
  .attr('y', d => yScale(d.dayDips))
  .attr('width', xScale.bandwidth() / 2 - 2)
  .attr('height', d => innerHeight - yScale(d.dayDips))
  .attr('fill', '#007BFF')
  .attr('data-day', d => d.day)
  .on('mouseenter', handleMouseEnter)
  .on('mouseleave', handleMouseLeave)
  .on('click', handleDayClick);

const nightBars = g.selectAll('.night-bar')
  .data(weeklyDipsData)
  .enter()
  .append('rect')
  .attr('class', 'night-bar clickable')
  .attr('x', d => xScale(d.day) + xScale.bandwidth() / 2 + 2)
  .attr('y', d => yScale(d.nightDips))
  .attr('width', xScale.bandwidth() / 2 - 2)
  .attr('height', d => innerHeight - yScale(d.nightDips))
  .attr('fill', '#6610F2')
  .attr('data-day', d => d.day)
  .on('mouseenter', handleMouseEnter)
  .on('mouseleave', handleMouseLeave)
  .on('click', handleDayClick);

// Add axes
g.append('g')
  .attr('class', 'x-axis')
  .attr('transform', `translate(0,${innerHeight})`)
  .call(d3.axisBottom(xScale))
  .selectAll('text')
  .style('font-size', '12px')
  .style('fill', 'var(--gray-700)');

g.append('g')
  .attr('class', 'y-axis')
  .call(d3.axisLeft(yScale).ticks(5))
  .selectAll('text')
  .style('font-size', '12px')
  .style('fill', 'var(--gray-700)');

// Y-axis label
g.append('text')
  .attr('transform', 'rotate(-90)')
  .attr('x', -innerHeight / 2)
  .attr('y', -35)
  .attr('text-anchor', 'middle')
  .style('font-size', '12px')
  .style('fill', 'var(--gray-700)')
  .text('Number of Dips');

// Legend
const legend = g.append('g')
  .attr('class', 'legend')
  .attr('transform', `translate(${innerWidth - 100}, 0)`);

legend.append('rect')
  .attr('width', 15)
  .attr('height', 15)
  .attr('fill', '#007BFF');

legend.append('text')
  .attr('x', 20)
  .attr('y', 12)
  .text('Day')
  .style('font-size', '12px');

legend.append('rect')
  .attr('y', 20)
  .attr('width', 15)
  .attr('height', 15)
  .attr('fill', '#6610F2');

legend.append('text')
  .attr('x', 20)
  .attr('y', 32)
  .text('Night')
  .style('font-size', '12px');
```

### 6.2 Time in Range Chart (Weekly View)

```javascript
// Stacked horizontal bar chart
const tirData = [
  { day: 'Mon', tbr: 5, tir: 68, tar: 27 },
  { day: 'Tue', tbr: 3, tir: 72, tar: 25 },
  // ... rest of week
];

// Stack generator
const stack = d3.stack()
  .keys(['tbr', 'tir', 'tar'])
  .order(d3.stackOrderNone)
  .offset(d3.stackOffsetNone);

const series = stack(tirData);

// X scale (percentage)
const xScale = d3.scaleLinear()
  .domain([0, 100])
  .range([0, innerWidth]);

// Y scale (days)
const yScale = d3.scaleBand()
  .domain(tirData.map(d => d.day))
  .range([0, innerHeight])
  .padding(0.3);

// Color scale
const colorScale = d3.scaleOrdinal()
  .domain(['tbr', 'tir', 'tar'])
  .range(['#DC3545', '#28A745', '#FF6B35']);

// Draw stacked bars
g.selectAll('.series')
  .data(series)
  .enter()
  .append('g')
  .attr('class', d => `series ${d.key}`)
  .attr('fill', d => colorScale(d.key))
  .selectAll('rect')
  .data(d => d)
  .enter()
  .append('rect')
  .attr('class', 'range-segment clickable')
  .attr('x', d => xScale(d[0]))
  .attr('y', d => yScale(d.data.day))
  .attr('width', d => xScale(d[1]) - xScale(d[0]))
  .attr('height', yScale.bandwidth())
  .on('mouseenter', function(event, d) {
    d3.select(this)
      .attr('opacity', 0.8)
      .attr('stroke', '#000')
      .attr('stroke-width', 2);
    
    // Show tooltip
    const segmentType = d3.select(this.parentNode).datum().key;
    const percentage = d.data[segmentType];
    showTooltip(event, `${segmentType.toUpperCase()}: ${percentage}%`);
  })
  .on('mouseleave', function() {
    d3.select(this)
      .attr('opacity', 1)
      .attr('stroke', 'none');
    hideTooltip();
  })
  .on('click', (event, d) => handleDayClick(d.data.day));

// Add percentage labels on segments
g.selectAll('.series')
  .selectAll('.label')
  .data(d => d)
  .enter()
  .append('text')
  .attr('class', 'label')
  .attr('x', d => xScale(d[0]) + (xScale(d[1]) - xScale(d[0])) / 2)
  .attr('y', d => yScale(d.data.day) + yScale.bandwidth() / 2)
  .attr('dy', '0.35em')
  .attr('text-anchor', 'middle')
  .style('font-size', '11px')
  .style('fill', '#FFF')
  .style('font-weight', 'bold')
  .style('pointer-events', 'none')
  .text(d => {
    const segmentType = d3.select(this.parentNode).datum().key;
    const percentage = d.data[segmentType];
    return percentage > 5 ? `${percentage}%` : ''; // Only show if >5%
  });
```

### 6.3 Glucose Curve Chart (Daily View)

```javascript
// 24-hour glucose timeline
const glucoseData = [
  { time: '00:00', value: 140, isMeal: false, isDip: false },
  { time: '01:00', value: 135, isMeal: false, isDip: false },
  { time: '03:15', value: 65, isMeal: false, isDip: true },
  // ... 24 hours of data
];

// Parse time
const parseTime = d3.timeParse('%H:%M');
const formatTime = d3.timeFormat('%I %p');

glucoseData.forEach(d => {
  d.parsedTime = parseTime(d.time);
});

// Scales
const xScale = d3.scaleTime()
  .domain([parseTime('00:00'), parseTime('23:59')])
  .range([0, innerWidth]);

const yScale = d3.scaleLinear()
  .domain([40, 300]) // Fixed range for glucose
  .range([innerHeight, 0]);

// Line generator
const line = d3.line()
  .x(d => xScale(d.parsedTime))
  .y(d => yScale(d.value))
  .curve(d3.curveMonotoneX); // Smooth curve

// Draw threshold zones
g.append('rect')
  .attr('class', 'low-zone')
  .attr('x', 0)
  .attr('y', yScale(70))
  .attr('width', innerWidth)
  .attr('height', yScale(40) - yScale(70))
  .attr('fill', 'rgba(220, 53, 69, 0.1)') // Light red
  .attr('stroke', '#DC3545')
  .attr('stroke-dasharray', '4,4')
  .attr('stroke-width', 1);

g.append('rect')
  .attr('class', 'target-zone')
  .attr('x', 0)
  .attr('y', yScale(180))
  .attr('width', innerWidth)
  .attr('height', yScale(70) - yScale(180))
  .attr('fill', 'rgba(40, 167, 69, 0.05)'); // Very light green

g.append('line')
  .attr('class', 'threshold-line')
  .attr('x1', 0)
  .attr('x2', innerWidth)
  .attr('y1', yScale(70))
  .attr('y2', yScale(70))
  .attr('stroke', '#DC3545')
  .attr('stroke-dasharray', '4,4')
  .attr('stroke-width', 2);

g.append('line')
  .attr('class', 'threshold-line')
  .attr('x1', 0)
  .attr('x2', innerWidth)
  .attr('y1', yScale(180))
  .attr('y2', yScale(180))
  .attr('stroke', '#FF6B35')
  .attr('stroke-dasharray', '4,4')
  .attr('stroke-width', 2);

// Draw glucose line
g.append('path')
  .datum(glucoseData)
  .attr('class', 'glucose-line')
  .attr('fill', 'none')
  .attr('stroke', '#007BFF')
  .attr('stroke-width', 3)
  .attr('d', line);

// Draw area under curve
const area = d3.area()
  .x(d => xScale(d.parsedTime))
  .y0(innerHeight)
  .y1(d => yScale(d.value))
  .curve(d3.curveMonotoneX);

g.append('path')
  .datum(glucoseData)
  .attr('class', 'glucose-area')
  .attr('fill', 'rgba(0, 123, 255, 0.1)')
  .attr('d', area);

// Draw event markers
const dipMarkers = g.selectAll('.dip-marker')
  .data(glucoseData.filter(d => d.isDip))
  .enter()
  .append('g')
  .attr('class', 'dip-marker clickable')
  .attr('transform', d => `translate(${xScale(d.parsedTime)},${yScale(d.value)})`);

dipMarkers.append('circle')
  .attr('r', 6)
  .attr('fill', '#DC3545')
  .attr('stroke', '#FFF')
  .attr('stroke-width', 2);

dipMarkers.append('text')
  .attr('dy', -12)
  .attr('text-anchor', 'middle')
  .style('font-size', '10px')
  .style('font-weight', 'bold')
  .style('fill', '#DC3545')
  .text('×');

// Marker interactions
dipMarkers
  .on('mouseenter', function(event, d) {
    d3.select(this).select('circle')
      .transition()
      .duration(100)
      .attr('r', 8);
    
    showTooltip(event, `Dip: ${d.value} mg/dL at ${d.time}<br>Click for details`);
  })
  .on('mouseleave', function() {
    d3.select(this).select('circle')
      .transition()
      .duration(100)
      .attr('r', 6);
    
    hideTooltip();
  })
  .on('click', (event, d) => expandEventDetail(d));

// Add axes with time formatting
g.append('g')
  .attr('class', 'x-axis')
  .attr('transform', `translate(0,${innerHeight})`)
  .call(d3.axisBottom(xScale)
    .ticks(d3.timeHour.every(2))
    .tickFormat(formatTime))
  .selectAll('text')
  .style('font-size', '11px');

g.append('g')
  .attr('class', 'y-axis')
  .call(d3.axisLeft(yScale).ticks(8))
  .selectAll('text')
  .style('font-size', '11px');

// Y-axis label
g.append('text')
  .attr('transform', 'rotate(-90)')
  .attr('x', -innerHeight / 2)
  .attr('y', -40)
  .attr('text-anchor', 'middle')
  .style('font-size', '12px')
  .text('Glucose (mg/dL)');

// Add brush for zooming (optional)
const brush = d3.brushX()
  .extent([[0, 0], [innerWidth, innerHeight]])
  .on('end', brushed);

g.append('g')
  .attr('class', 'brush')
  .call(brush);

function brushed(event) {
  if (!event.selection) return;
  
  const [x0, x1] = event.selection.map(xScale.invert);
  
  // Update x-scale domain
  xScale.domain([x0, x1]);
  
  // Redraw line and markers
  g.select('.glucose-line')
    .transition()
    .duration(500)
    .attr('d', line);
  
  g.select('.glucose-area')
    .transition()
    .duration(500)
    .attr('d', area);
  
  g.selectAll('.dip-marker')
    .transition()
    .duration(500)
    .attr('transform', d => `translate(${xScale(d.parsedTime)},${yScale(d.value)})`);
  
  g.select('.x-axis')
    .transition()
    .duration(500)
    .call(d3.axisBottom(xScale).tickFormat(formatTime));
}
```

### 6.4 Vital Signs Gauges

```javascript
// Circular gauge for heart rate
function createHeartRateGauge(container, value, min = 40, max = 180) {
  const size = 150;
  const strokeWidth = 12;
  const radius = (size / 2) - strokeWidth;
  
  const svg = d3.select(container)
    .append('svg')
    .attr('width', size)
    .attr('height', size)
    .attr('role', 'img')
    .attr('aria-label', `Heart rate: ${value} bpm`);
  
  const g = svg.append('g')
    .attr('transform', `translate(${size / 2},${size / 2})`);
  
  // Background arc
  const backgroundArc = d3.arc()
    .innerRadius(radius - strokeWidth)
    .outerRadius(radius)
    .startAngle(-Math.PI * 0.75)
    .endAngle(Math.PI * 0.75);
  
  g.append('path')
    .attr('d', backgroundArc)
    .attr('fill', 'var(--gray-200)');
  
  // Value arc
  const angleScale = d3.scaleLinear()
    .domain([min, max])
    .range([-Math.PI * 0.75, Math.PI * 0.75]);
  
  const valueArc = d3.arc()
    .innerRadius(radius - strokeWidth)
    .outerRadius(radius)
    .startAngle(-Math.PI * 0.75)
    .endAngle(angleScale(value));
  
  // Color based on value
  const color = value < 60 || value > 100 ? '#FFC107' : '#28A745';
  
  g.append('path')
    .attr('d', valueArc)
    .attr('fill', color)
    .transition()
    .duration(1000)
    .attrTween('d', function() {
      const interpolate = d3.interpolate(-Math.PI * 0.75, angleScale(value));
      return function(t) {
        return d3.arc()
          .innerRadius(radius - strokeWidth)
          .outerRadius(radius)
          .startAngle(-Math.PI * 0.75)
          .endAngle(interpolate(t))();
      };
    });
  
  // Center text
  g.append('text')
    .attr('text-anchor', 'middle')
    .attr('dy', '0.35em')
    .style('font-size', '32px')
    .style('font-weight', 'bold')
    .style('fill', color)
    .text(value);
  
  g.append('text')
    .attr('text-anchor', 'middle')
    .attr('dy', '2em')
    .style('font-size', '14px')
    .style('fill', 'var(--gray-600)')
    .text('bpm');
}
```

---

## 7. Data Flow Architecture

### 7.1 API Integration

**Endpoint Specifications:**
```javascript
const API_BASE_URL = process.env.REACT_APP_API_URL || 'https://api.example.com/v1';

// Authentication token passed from external system
const AUTH_TOKEN = window.dashboardConfig.authToken;

// API Service
class DiabetesDashboardAPI {
  constructor(authToken) {
    this.authToken = authToken;
    this.headers = {
      'Authorization': `Bearer ${authToken}`,
      'Content-Type': 'application/json'
    };
  }
  
  // Get patients for logged-in user
  async getPatients() {
    const response = await fetch(`${API_BASE_URL}/users/${userId}/patients`, {
      headers: this.headers
    });
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    
    return await response.json();
    
    /* Expected response:
    {
      "patients": [
        {
          "id": "P12345",
          "name": "John Doe",
          "age": 45,
          "last_sync": "2025-10-01T14:32:00Z",
          "alerts": {
            "critical": 0,
            "warning": 2
          }
        }
      ]
    }
    */
  }
  
  // Get patient data for date range
  async getPatientData(patientId, startDate, endDate) {
    const url = new URL(`${API_BASE_URL}/patients/${patientId}/data`);
    url.searchParams.append('start_date', startDate);
    url.searchParams.append('end_date', endDate);
    
    const response = await fetch(url, {
      headers: this.headers
    });
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    
    return await response.json();
    
    /* Expected response: See Section 2.2 JSON schema */
  }
  
  // Get specific day details (optimized endpoint)
  async getDayDetails(patientId, date) {
    const response = await fetch(
      `${API_BASE_URL}/patients/${patientId}/days/${date}`,
      { headers: this.headers }
    );
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    
    return await response.json();
  }
}
```

### 7.2 State Management (React)

```javascript
// Context for global state
import React, { createContext, useContext, useReducer } from 'react';

const DashboardContext = createContext();

// State structure
const initialState = {
  user: {
    id: null,
    role: null,
    token: null
  },
  currentView: 'patient_list', // 'patient_list' | 'weekly_overview' | 'daily_drilldown'
  selectedPatient: null,
  dateRange: {
    start: null,
    end: null
  },
  patientData: null,
  loading: false,
  error: null,
  navigationHistory: []
};

// Actions
const actions = {
  SET_USER: 'SET_USER',
  SET_VIEW: 'SET_VIEW',
  SELECT_PATIENT: 'SELECT_PATIENT',
  SET_DATE_RANGE: 'SET_DATE_RANGE',
  SET_PATIENT_DATA: 'SET_PATIENT_DATA',
  SET_LOADING: 'SET_LOADING',
  SET_ERROR: 'SET_ERROR',
  PUSH_NAVIGATION: 'PUSH_NAVIGATION',
  POP_NAVIGATION: 'POP_NAVIGATION'
};

// Reducer
function dashboardReducer(state, action) {
  switch (action.type) {
    case actions.SET_USER:
      return {
        ...state,
        user: action.payload
      };
    
    case actions.SET_VIEW:
      return {
        ...state,
        currentView: action.payload
      };
    
    case actions.SELECT_PATIENT:
      return {
        ...state,
        selectedPatient: action.payload,
        currentView: 'weekly_overview'
      };
    
    case actions.SET_DATE_RANGE:
      return {
        ...state,
        dateRange: action.payload
      };
    
    case actions.SET_PATIENT_DATA:
      return {
        ...state,
        patientData: action.payload,
        loading: false,
        error: null
      };
    
    case actions.SET_LOADING:
      return {
        ...state,
        loading: action.payload
      };
    
    case actions.SET_ERROR:
      return {
        ...state,
        error: action.payload,
        loading: false
      };
    
    case actions.PUSH_NAVIGATION:
      return {
        ...state,
        navigationHistory: [...state.navigationHistory, action.payload]
      };
    
    case actions.POP_NAVIGATION:
      const newHistory = [...state.navigationHistory];
      const previousView = newHistory.pop();
      return {
        ...state,
        navigationHistory: newHistory,
        currentView: previousView || 'patient_list'
      };
    
    default:
      return state;
  }
}

// Provider component
export function DashboardProvider({ children }) {
  const [state, dispatch] = useReducer(dashboardReducer, initialState);
  
  return (
    <DashboardContext.Provider value={{ state, dispatch }}>
      {children}
    </DashboardContext.Provider>
  );
}

// Hook for accessing context
export function useDashboard() {
  const context = useContext(DashboardContext);
  if (!context) {
    throw new Error('useDashboard must be used within DashboardProvider');
  }
  return context;
}
```

### 7.3 Data Processing & Calculations

```javascript
// Utility functions for metric calculations

class MetricsCalculator {
  
  // Calculate Time in Range percentages
  static calculateTIR(glucoseReadings, ranges = { low: 70, high: 180 }) {
    const total = glucoseReadings.length;
    
    const tbr = glucoseReadings.filter(r => r.value < ranges.low).length;
    const tir = glucoseReadings.filter(r => r.value >= ranges.low && r.value <= ranges.high).length;
    const tar = glucoseReadings.filter(r => r.value > ranges.high).length;
    
    return {
      tbr: Math.round((tbr / total) * 100 * 10) / 10, // Round to 1 decimal
      tir: Math.round((tir / total) * 100 * 10) / 10,
      tar: Math.round((tar / total) * 100 * 10) / 10
    };
  }
  
  // Identify glucose dips
  static identifyDips(glucoseReadings, threshold = 70, minDuration = 15) {
    const dips = [];
    let currentDip = null;
    
    glucoseReadings.forEach((reading, index) => {
      if (reading.value < threshold) {
        if (!currentDip) {
          // Start new dip
          currentDip = {
            start: reading.timestamp,
            startIndex: index,
            values: [reading],
            nadir: reading.value
          };
        } else {
          // Continue existing dip
          currentDip.values.push(reading);
          if (reading.value < currentDip.nadir) {
            currentDip.nadir = reading.value;
            currentDip.nadirTime = reading.timestamp;
          }
        }
      } else {
        if (currentDip) {
          // End current dip
          currentDip.end = glucoseReadings[index - 1].timestamp;
          currentDip.duration = this.calculateDuration(
            currentDip.start, 
            currentDip.end
          );
          
          // Only count if duration >= minDuration minutes
          if (currentDip.duration >= minDuration) {
            dips.push({
              type: 'dip',
              timestamp: currentDip.start,
              endTime: currentDip.end,
              duration: currentDip.duration,
              nadir: currentDip.nadir,
              nadirTime: currentDip.nadirTime,
              isNight: this.isNighttime(currentDip.start)
            });
          }
          
          currentDip = null;
        }
      }
    });
    
    return dips;
  }
  
  // Calculate meal spikes
  static calculateMealSpikes(glucoseReadings, meals, windowMinutes = 120) {
    return meals.map(meal => {
      const mealTime = new Date(meal.timestamp);
      const windowEnd = new Date(mealTime.getTime() + windowMinutes * 60000);
      
      // Get readings in 2-hour window
      const windowReadings = glucoseReadings.filter(r => {
        const time = new Date(r.timestamp);
        return time >= mealTime && time <= windowEnd;
      });
      
      // Get baseline (reading just before meal)
      const baselineReading = glucoseReadings
        .filter(r => new Date(r.timestamp) <= mealTime)
        .slice(-1)[0];
      
      if (!baselineReading || windowReadings.length === 0) {
        return null;
      }
      
      const baseline = baselineReading.value;
      const peak = Math.max(...windowReadings.map(r => r.value));
      const peakTime = windowReadings.find(r => r.value === peak).timestamp;
      const spike = peak - baseline;
      
      return {
        mealName: meal.name,
        timestamp: meal.timestamp,
        baseline,
        peak,
        peakTime,
        spike: Math.round(spike * 10) / 10,
        carbs: meal.carbs || null,
        insulin: meal.insulin || null
      };
    }).filter(s => s !== null);
  }
  
  // Calculate Nocturnal AUC
  static calculateNAUC(glucoseReadings, nightStart = '22:00', nightEnd = '06:00') {
    // Filter readings during night hours
    const nightReadings = glucoseReadings.filter(r => {
      const time = new Date(r.timestamp);
      const hour = time.getHours();
      const nightStartHour = parseInt(nightStart.split(':')[0]);
      const nightEndHour = parseInt(nightEnd.split(':')[0]);
      
      return (hour >= nightStartHour || hour < nightEndHour);
    });
    
    if (nightReadings.length < 2) return 0;
    
    // Calculate area using trapezoidal rule
    let auc = 0;
    for (let i = 1; i < nightReadings.length; i++) {
      const t1 = new Date(nightReadings[i - 1].timestamp);
      const t2 = new Date(nightReadings[i].timestamp);
      const hoursDiff = (t2 - t1) / (1000 * 60 * 60); // Convert to hours
      
      const avgGlucose = (nightReadings[i - 1].value + nightReadings[i].value) / 2;
      auc += avgGlucose * hoursDiff;
    }
    
    return Math.round(auc * 10) / 10; // Round to 1 decimal
  }
  
  // Calculate AGP statistics
  static calculateAGP(glucoseReadings) {
    const values = glucoseReadings.map(r => r.value).sort((a, b) => a - b);
    const n = values.length;
    
    // Median
    const median = n % 2 === 0
      ? (values[n / 2 - 1] + values[n / 2]) / 2
      : values[Math.floor(n / 2)];
    
    // Percentiles
    const percentile = (p) => {
      const index = Math.ceil((p / 100) * n) - 1;
      return values[index];
    };
    
    // Coefficient of variation
    const mean = values.reduce((sum, v) => sum + v, 0) / n;
    const variance = values.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / n;
    const stdDev = Math.sqrt(variance);
    const cv = (stdDev / mean) * 100;
    
    return {
      median: Math.round(median),
      mean: Math.round(mean),
      p10: percentile(10),
      p25: percentile(25),
      p75: percentile(75),
      p90: percentile(90),
      variability: Math.round(cv),
      stdDev: Math.round(stdDev * 10) / 10
    };
  }
  
  // Helper: Calculate duration between timestamps in minutes
  static calculateDuration(start, end) {
    const startTime = new Date(start);
    const endTime = new Date(end);
    return Math.round((endTime - startTime) / (1000 * 60)); // Minutes
  }
  
  // Helper: Check if time is during night hours
  static isNighttime(timestamp, nightStart = 22, nightEnd = 6) {
    const hour = new Date(timestamp).getHours();
    return hour >= nightStart || hour < nightEnd;
  }
}

export default MetricsCalculator;
```

---

## 8. Accessibility Compliance (WCAG 2.1 AA)

### 8.1 Semantic HTML Structure

```html
<!-- Proper semantic markup -->
<main role="main" aria-label="Patient Dashboard">
  
  <header role="banner">
    <nav aria-label="Patient navigation">
      <button aria-label="Return to previous view">Back</button>
    </nav>
  </header>
  
  <section aria-labelledby="metrics-heading">
    <h2 id="metrics-heading">Weekly Metrics Overview</h2>
    
    <article aria-labelledby="dips-heading">
      <h3 id="dips-heading">Glucose Dips</h3>
      <div role="img" aria-label="Bar chart showing daily glucose dips">
        <!-- D3 chart -->
      </div>
      <table role="table" aria-label="Glucose dips data">
        <!-- Accessible data table fallback -->
      </table>
    </article>
    
  </section>
  
</main>
```

### 8.2 ARIA Labels for Charts

```javascript
// Add ARIA attributes to D3 charts
svg.attr('role', 'img')
   .attr('aria-label', 'Weekly glucose dips bar chart showing 23 total dips')
   .attr('aria-describedby', 'chart-description');

// Add description
d3.select('#dips-chart')
  .append('div')
  .attr('id', 'chart-description')
  .attr('class', 'sr-only') // Screen reader only
  .html(`
    Bar chart displaying glucose dips for the week of October 1-7.
    Monday had 3 dips (2 during day, 1 at night).
    Tuesday had 3 dips (1 during day, 2 at night).
    Saturday had the highest with 7 dips, exceeding the threshold.
    Total weekly dips: 23.
  `);
```

### 8.3 Keyboard Navigation

```javascript
// All interactive elements must be keyboard accessible
const interactiveElements = document.querySelectorAll('.clickable');

interactiveElements.forEach(element => {
  // Make focusable
  element.setAttribute('tabindex', '0');
  
  // Add keyboard handlers
  element.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      element.click(); // Trigger click handler
    }
  });
  
  // Focus styling
  element.addEventListener('focus', () => {
    element.style.outline = '2px dashed #007BFF';
    element.style.outlineOffset = '2px';
  });
  
  element.addEventListener('blur', () => {
    element.style.outline = 'none';
  });
});

// Focus trap for modals
function trapFocus(modalElement) {
  const focusableElements = modalElement.querySelectorAll(
    'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
  );
  
  const firstElement = focusableElements[0];
  const lastElement = focusableElements[focusableElements.length - 1];
  
  modalElement.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') {
      if (event.shiftKey) { // Shift + Tab
        if (document.activeElement === firstElement) {
          event.preventDefault();
          lastElement.focus();
        }
      } else { // Tab
        if (document.activeElement === lastElement) {
          event.preventDefault();
          firstElement.focus();
        }
      }
    }
    
    if (event.key === 'Escape') {
      closeModal(modalElement);
    }
  });
}
```

### 8.4 Color Contrast Requirements

```css
/* All text must meet WCAG AA contrast ratio (4.5:1 for normal text, 3:1 for large text) */

/* Verified combinations: */
.text-on-white {
  color: #212529; /* 16.1:1 ratio ✓ */
}

.text-secondary {
  color: #495057; /* 8.9:1 ratio ✓ */
}

.button-primary {
  background: #007BFF;
  color: #FFFFFF; /* 4.5:1 ratio ✓ */
}

.alert-critical {
  background: #DC3545;
  color: #FFFFFF; /* 4.7:1 ratio ✓ */
}

.alert-warning {
  background: #FFC107;
  color: #212529; /* 10.4:1 ratio ✓ */
}

/* Never rely on color alone - use icons/text too */
.status-indicator {
  /* BAD: Only color */
  background: green;
  
  /* GOOD: Color + icon + text */
  background: #28A745;
}

.status-indicator::before {
  content: "✓";
  margin-right: 4px;
}

.status-indicator-text {
  font-weight: 600;
}
```

### 8.5 Screen Reader Support

```css
/* Screen reader only class */
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border-width: 0;
}

/* Skip link for keyboard navigation */
.skip-link {
  position: absolute;
  top: -40px;
  left: 0;
  background: #007BFF;
  color: white;
  padding: 8px;
  text-decoration: none;
  z-index: 10000;
}

.skip-link:focus {
  top: 0;
}
```

```html
<!-- Skip navigation link -->
<a href="#main-content" class="skip-link">Skip to main content</a>

<!-- Live region for dynamic updates -->
<div role="status" aria-live="polite" aria-atomic="true" class="sr-only">
  <!-- Announce updates like "Data loaded for patient John Doe" -->
</div>

<!-- Loading state announcement -->
<div role="alert" aria-live="assertive" class="sr-only">
  <span id="loading-message"></span>
</div>
```

---

## 9. Development Guidelines

### 9.1 File Structure

```
diabetes-dashboard/
├── public/
│   ├── index.html
│   └── assets/
│       ├── icons/
│       └── fonts/
├── src/
│   ├── components/
│   │   ├── Header/
│   │   │   ├── Header.jsx
│   │   │   ├── Header.module.css
│   │   │   └── Header.test.js
│   │   ├── Charts/
│   │   │   ├── DipsChart.jsx
│   │   │   ├── TIRChart.jsx
│   │   │   ├── GlucoseCurve.jsx
│   │   │   └── VitalsGauge.jsx
│   │   ├── MetricCards/
│   │   │   ├── FBSCard.jsx
│   │   │   ├── AGPCard.jsx
│   │   │   └── MetricCard.jsx
│   │   └── Navigation/
│   │       ├── BackButton.jsx
│   │       └── Breadcrumb.jsx
│   ├── views/
│   │   ├── PatientList.jsx
│   │   ├── WeeklyOverview.jsx
│   │   ├── DailyDrilldown.jsx
│   │   └── EventDetail.jsx
│   ├── hooks/
│   │   ├── useDashboard.js
│   │   ├── usePatientData.js
│   │   └── useMetricsCalculator.js
│   ├── services/
│   │   ├── api.js
│   │   └── metricsCalculator.js
│   ├── utils/
│   │   ├── dateHelpers.js
│   │   ├── formatters.js
│   │   └── validators.js
│   ├── styles/
│   │   ├── variables.css      /* Design tokens */
│   │   ├── global.css         /* Reset, base styles */
│   │   └── utilities.css      /* Utility classes */
│   ├── context/
│   │   └── DashboardContext.jsx
│   ├── App.jsx
│   └── index.jsx
├── package.json
├── vite.config.js
└── README.md
```

### 9.2 Code Separation Rules

**CRITICAL: Strict separation of concerns**

```jsx
// ❌ BAD: Mixing concerns
function BadComponent() {
  return (
    <div style={{ color: 'red', padding: '16px' }}>
      <h1>Title</h1>
      <script>alert('No inline JS!')</script>
    </div>
  );
}

// ✅ GOOD: Proper separation
// Component.jsx (Structure + Behavior)
import React from 'react';
import styles from './Component.module.css';

function GoodComponent() {
  const handleClick = () => {
    // Behavior in JS
  };
  
  return (
    <div className={styles.container}>
      <h1 className={styles.title}>Title</h1>
      <button onClick={handleClick}>Click</button>
    </div>
  );
}

// Component.module.css (Presentation)
.container {
  padding: var(--space-4);
}

.title {
  color: var(--health-critical);
  font-size: var(--text-2xl);
}
```

### 9.3 CSS Modules Convention

```css
/* DipsChart.module.css */
.chartContainer {
  width: 100%;
  max-width: 400px;
  padding: var(--space-4);
  background: var(--white);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-md);
}

.chartTitle {
  font-size: var(--text-xl);
  font-weight: var(--weight-semibold);
  color: var(--gray-900);
  margin-bottom: var(--space-3);
}

.chartSvg {
  width: 100%;
  height: auto;
}

/* Interaction states */
.barClickable {
  cursor: pointer;
  transition: opacity var(--timing-fast) var(--easing-standard);
}

.barClickable:hover {
  opacity: 0.8;
}

.barClickable:focus {
  outline: 2px dashed var(--primary-blue);
  outline-offset: 2px;
}

/* Responsive */
@media (max-width: 768px) {
  .chartContainer {
    padding: var(--space-3);
    max-width: 100%;
  }
}
```

### 9.4 Component Example (Complete)

```jsx
// DipsChart.jsx
import React, { useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';
import styles from './DipsChart.module.css';
import { useDashboard } from '../../context/DashboardContext';

/**
 * Displays weekly glucose dips as a grouped bar chart
 * @param {Object} props
 * @param {Array} props.data - Weekly dips data
 * @param {Function} props.onDayClick - Handler for day selection
 */
function DipsChart({ data, onDayClick }) {
  const svgRef = useRef(null);
  const [dimensions, setDimensions] = useState({ width: 400, height: 200 });
  const { state } = useDashboard();
  
  // Handle responsive resize
  useEffect(() => {
    const handleResize = () => {
      if (svgRef.current) {
        const containerWidth = svgRef.current.parentElement.offsetWidth;
        setDimensions({
          width: Math.min(containerWidth, 400),
          height: 200
        });
      }
    };
    
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);
  
  // Render chart
  useEffect(() => {
    if (!data || data.length === 0 || !svgRef.current) return;
    
    // Clear previous chart
    d3.select(svgRef.current).selectAll('*').remove();
    
    // Chart configuration
    const margin = { top: 20, right: 20, bottom: 40, left: 50 };
    const width = dimensions.width - margin.left - margin.right;
    const height = dimensions.height - margin.top - margin.bottom;
    
    // Create SVG
    const svg = d3.select(svgRef.current)
      .attr('width', dimensions.width)
      .attr('height', dimensions.height)
      .attr('role', 'img')
      .attr('aria-label', `Weekly glucose dips chart with ${data.reduce((sum, d) => sum + d.total, 0)} total dips`);
    
    const g = svg.append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);
    
    // Scales
    const xScale = d3.scaleBand()
      .domain(data.map(d => d.day))
      .range([0, width])
      .padding(0.2);
    
    const yScale = d3.scaleLinear()
      .domain([0, d3.max(data, d => d.total) + 1])
      .nice()
      .range([height, 0]);
    
    // Draw bars
    const dayBars = g.selectAll('.day-bar')
      .data(data)
      .enter()
      .append('rect')
      .attr('class', styles.barClickable)
      .attr('x', d => xScale(d.day))
      .attr('y', height)
      .attr('width', xScale.bandwidth() / 2 - 2)
      .attr('height', 0)
      .attr('fill', 'var(--primary-blue)')
      .attr('tabindex', '0')
      .attr('role', 'button')
      .attr('aria-label', d => `${d.day}: ${d.dayDips} day dips, click to view details`)
      .on('click', (event, d) => onDayClick(d.date))
      .on('keydown', (event, d) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onDayClick(d.date);
        }
      });
    
    // Animate bars
    dayBars.transition()
      .duration(500)
      .ease(d3.easeCubicOut)
      .attr('y', d => yScale(d.dayDips))
      .attr('height', d => height - yScale(d.dayDips));
    
    // ... rest of chart rendering (night bars, axes, legend)
    
  }, [data, dimensions, onDayClick]);
  
  return (
    <div className={styles.chartContainer}>
      <h3 className={styles.chartTitle}>
        Glucose Dips - Week of {state.dateRange.start}
      </h3>
      <svg ref={svgRef} className={styles.chartSvg}></svg>
      <div className="sr-only" id="chart-description">
        {/* Accessible description */}
        Bar chart showing glucose dips for each day of the week.
        Click any day to view detailed information.
      </div>
    </div>
  );
}

export default DipsChart;
```

### 9.5 Testing Requirements

```javascript
// DipsChart.test.js (continued)
import { render, screen, fireEvent } from '@testing-library/react';
import DipsChart from './DipsChart';
import { DashboardProvider } from '../../context/DashboardContext';

describe('DipsChart', () => {
  const mockData = [
    { day: 'Mon', date: '2025-10-01', dayDips: 2, nightDips: 1, total: 3 },
    { day: 'Tue', date: '2025-10-02', dayDips: 1, nightDips: 2, total: 3 }
  ];
  
  const mockOnDayClick = jest.fn();
  
  const renderWithContext = (component) => {
    return render(
      <DashboardProvider>
        {component}
      </DashboardProvider>
    );
  };
  
  test('renders chart with correct title', () => {
    renderWithContext(<DipsChart data={mockData} onDayClick={mockOnDayClick} />);
    expect(screen.getByRole('img')).toBeInTheDocument();
  });
  
  test('calls onDayClick when day is clicked', () => {
    renderWithContext(<DipsChart data={mockData} onDayClick={mockOnDayClick} />);
    const dayButton = screen.getByLabelText(/Mon.*day dips/i);
    fireEvent.click(dayButton);
    expect(mockOnDayClick).toHaveBeenCalledWith('2025-10-01');
  });
  
  test('supports keyboard navigation', () => {
    renderWithContext(<DipsChart data={mockData} onDayClick={mockOnDayClick} />);
    const dayButton = screen.getByLabelText(/Mon.*day dips/i);
    fireEvent.keyDown(dayButton, { key: 'Enter' });
    expect(mockOnDayClick).toHaveBeenCalledWith('2025-10-01');
  });
  
  test('renders accessible description', () => {
    renderWithContext(<DipsChart data={mockData} onDayClick={mockOnDayClick} />);
    expect(screen.getByText(/Bar chart showing glucose dips/i)).toBeInTheDocument();
  });
  
  test('handles empty data gracefully', () => {
    renderWithContext(<DipsChart data={[]} onDayClick={mockOnDayClick} />);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
  
  test('displays alert indicators for high dip counts', () => {
    const highDipData = [
      { day: 'Sat', date: '2025-10-06', dayDips: 4, nightDips: 3, total: 7 }
    ];
    renderWithContext(<DipsChart data={highDipData} onDayClick={mockOnDayClick} />);
    expect(screen.getByText('🚨')).toBeInTheDocument();
  });
});
9.6 Performance Optimization
javascript// Memoization for expensive calculations
import { useMemo } from 'react';

function WeeklyOverview({ patientData }) {
  // Memoize calculations to avoid re-computing on every render
  const weeklyMetrics = useMemo(() => {
    if (!patientData) return null;
    
    return {
      dips: MetricsCalculator.identifyDips(patientData.glucoseReadings),
      tir: MetricsCalculator.calculateTIR(patientData.glucoseReadings),
      avgGlucose: calculateAverage(patientData.glucoseReadings),
      mealSpikes: MetricsCalculator.calculateMealSpikes(
        patientData.glucoseReadings, 
        patientData.meals
      ),
      nauc: MetricsCalculator.calculateNAUC(patientData.glucoseReadings)
    };
  }, [patientData]);
  
  return (
    // ... component JSX
  );
}

// Lazy loading for code splitting
import React, { lazy, Suspense } from 'react';

const DailyDrilldown = lazy(() => import('./views/DailyDrilldown'));
const EventDetail = lazy(() => import('./views/EventDetail'));

function App() {
  return (
    <Suspense fallback={<LoadingSpinner />}>
      <DailyDrilldown />
    </Suspense>
  );
}

// Debounce resize events
import { debounce } from 'lodash';

useEffect(() => {
  const handleResize = debounce(() => {
    // Resize logic
  }, 150);
  
  window.addEventListener('resize', handleResize);
  return () => {
    handleResize.cancel();
    window.removeEventListener('resize', handleResize);
  };
}, []);

10. Data Schema Specifications
10.1 API Response Format
typescript// TypeScript interfaces for type safety

interface Patient {
  id: string;
  name: string;
  age: number;
  dateOfBirth: string; // ISO 8601
  lastSync: string; // ISO 8601
  alerts: {
    critical: number;
    warning: number;
  };
  devices: string[]; // ["CGM", "Fitness Band"]
}

interface GlucoseReading {
  timestamp: string; // ISO 8601
  value: number; // mg/dL
  source: 'CGM' | 'Meter';
  calibrated: boolean;
}

interface Meal {
  timestamp: string;
  name: string;
  carbs?: number; // grams
  protein?: number;
  fat?: number;
  insulin?: number; // units
  notes?: string;
}

interface VitalReading {
  timestamp: string;
  type: 'blood_pressure' | 'heart_rate' | 'temperature' | 'spo2';
  value: number | { systolic: number; diastolic: number };
  unit: string;
}

interface PatientData {
  patient: Patient;
  dateRange: {
    start: string; // ISO 8601
    end: string;
  };
  glucoseReadings: GlucoseReading[];
  meals: Meal[];
  vitals: VitalReading[];
  activities: Activity[];
  insulinDoses: InsulinDose[];
  aggregates: {
    fbs: {
      average: number;
      count: number;
      change: number; // percentage
    };
    agp: {
      median: number;
      p10: number;
      p25: number;
      p75: number;
      p90: number;
      variability: number; // CV%
    };
  };
}
10.2 Complete API Response Example
json{
  "patient": {
    "id": "P12345",
    "name": "John Doe",
    "age": 45,
    "dateOfBirth": "1980-03-15",
    "lastSync": "2025-10-01T14:32:00Z",
    "alerts": {
      "critical": 0,
      "warning": 2
    },
    "devices": ["Dexcom G7", "Apple Watch Series 8"]
  },
  "dateRange": {
    "start": "2025-10-01T00:00:00Z",
    "end": "2025-10-07T23:59:59Z"
  },
  "glucoseReadings": [
    {
      "timestamp": "2025-10-01T00:00:00Z",
      "value": 140,
      "source": "CGM",
      "calibrated": true
    },
    {
      "timestamp": "2025-10-01T00:05:00Z",
      "value": 138,
      "source": "CGM",
      "calibrated": true
    }
    // ... 5-minute intervals for 7 days (~2,016 readings)
  ],
  "meals": [
    {
      "timestamp": "2025-10-01T08:15:00Z",
      "name": "Breakfast",
      "carbs": 45,
      "protein": 12,
      "fat": 8,
      "insulin": 3,
      "notes": "Oatmeal with banana"
    }
  ],
  "vitals": [
    {
      "timestamp": "2025-10-01T08:00:00Z",
      "type": "blood_pressure",
      "value": {
        "systolic": 122,
        "diastolic": 78
      },
      "unit": "mmHg"
    },
    {
      "timestamp": "2025-10-01T08:00:00Z",
      "type": "heart_rate",
      "value": 72,
      "unit": "bpm"
    }
  ],
  "activities": [
    {
      "timestamp": "2025-10-01T17:30:00Z",
      "type": "walking",
      "duration": 30,
      "intensity": "moderate"
    }
  ],
  "insulinDoses": [
    {
      "timestamp": "2025-10-01T08:15:00Z",
      "type": "rapid",
      "units": 3,
      "medication": "Humalog"
    },
    {
      "timestamp": "2025-10-01T22:00:00Z",
      "type": "long_acting",
      "units": 12,
      "medication": "Lantus"
    }
  ],
  "aggregates": {
    "fbs": {
      "average": 95,
      "count": 28,
      "change": 3.2
    },
    "agp": {
      "median": 140,
      "p10": 95,
      "p25": 118,
      "p75": 165,
      "p90": 185,
      "variability": 25
    }
  }
}

11. Deployment & Environment Configuration
11.1 Environment Variables
bash# .env.production
REACT_APP_API_URL=https://api.diabetes-dashboard.com/v1
REACT_APP_ENV=production
REACT_APP_SENTRY_DSN=https://your-sentry-dsn
REACT_APP_ANALYTICS_ID=UA-XXXXXXXXX-X

# .env.development
REACT_APP_API_URL=http://localhost:3000/api/v1
REACT_APP_ENV=development
REACT_APP_ENABLE_MOCK_DATA=true
11.2 Build Configuration
javascript// vite.config.js
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks: {
          'd3': ['d3'],
          'react-vendor': ['react', 'react-dom'],
          'utils': ['lodash', 'date-fns']
        }
      }
    }
  },
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true
      }
    }
  }
});
11.3 Browser Compatibility
Minimum Requirements:

Chrome 90+
Firefox 88+
Safari 14+
Edge 90+

Polyfills Required:
javascript// Include in index.html for older browsers
<script src="https://polyfill.io/v3/polyfill.min.js?features=es6,es7,es2018,es2019"></script>

12. Security Considerations
12.1 Data Protection
javascript// Never log sensitive data
console.log(patientData); // ❌ BAD

// Sanitize before logging
console.log({
  patientId: patientData.id,
  recordCount: patientData.glucoseReadings.length
}); // ✅ GOOD

// XSS Prevention
function sanitizeInput(input) {
  return input
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

// Content Security Policy
// Set in HTML meta tag or server headers
<meta http-equiv="Content-Security-Policy" 
      content="default-src 'self'; 
               script-src 'self' https://cdnjs.cloudflare.com; 
               style-src 'self' 'unsafe-inline';
               img-src 'self' data: https:;
               connect-src 'self' https://api.diabetes-dashboard.com">
12.2 Authentication Flow
javascript// Token refresh mechanism
class AuthService {
  constructor() {
    this.token = null;
    this.refreshToken = null;
    this.tokenExpiryTime = null;
  }
  
  async initialize(config) {
    this.token = config.authToken;
    this.refreshToken = config.refreshToken;
    
    // Decode JWT to get expiry
    const payload = this.parseJWT(this.token);
    this.tokenExpiryTime = payload.exp * 1000;
    
    // Set up auto-refresh
    this.scheduleTokenRefresh();
  }
  
  scheduleTokenRefresh() {
    const now = Date.now();
    const timeUntilExpiry = this.tokenExpiryTime - now;
    const refreshTime = timeUntilExpiry - (5 * 60 * 1000); // 5 min before expiry
    
    if (refreshTime > 0) {
      setTimeout(() => this.refreshAuthToken(), refreshTime);
    }
  }
  
  async refreshAuthToken() {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          refreshToken: this.refreshToken
        })
      });
      
      const data = await response.json();
      this.token = data.authToken;
      this.tokenExpiryTime = this.parseJWT(this.token).exp * 1000;
      
      this.scheduleTokenRefresh();
    } catch (error) {
      console.error('Token refresh failed:', error);
      // Redirect to login
      window.location.href = '/login';
    }
  }
  
  parseJWT(token) {
    const base64Url = token.split('.')[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(window.atob(base64));
  }
}

13. Error Handling Patterns
13.1 API Error Handling
javascriptasync function fetchPatientData(patientId, startDate, endDate) {
  try {
    const response = await api.getPatientData(patientId, startDate, endDate);
    return { success: true, data: response };
  } catch (error) {
    // Network errors
    if (error.message === 'Failed to fetch') {
      return {
        success: false,
        error: {
          type: 'NETWORK_ERROR',
          message: 'Unable to connect. Please check your internet connection.',
          userMessage: 'Connection problem',
          retryable: true
        }
      };
    }
    
    // HTTP errors
    if (error.response) {
      const status = error.response.status;
      
      switch (status) {
        case 401:
          return {
            success: false,
            error: {
              type: 'AUTH_ERROR',
              message: 'Session expired. Please log in again.',
              userMessage: 'Session expired',
              retryable: false,
              action: 'REDIRECT_LOGIN'
            }
          };
        
        case 403:
          return {
            success: false,
            error: {
              type: 'PERMISSION_ERROR',
              message: 'You do not have permission to view this patient.',
              userMessage: 'Access denied',
              retryable: false
            }
          };
        
        case 404:
          return {
            success: false,
            error: {
              type: 'NOT_FOUND',
              message: 'Patient data not found.',
              userMessage: 'Data not found',
              retryable: false
            }
          };
        
        case 500:
        case 502:
        case 503:
          return {
            success: false,
            error: {
              type: 'SERVER_ERROR',
              message: 'Server error. Please try again later.',
              userMessage: 'Server problem',
              retryable: true
            }
          };
        
        default:
          return {
            success: false,
            error: {
              type: 'UNKNOWN_ERROR',
              message: `Unexpected error (${status})`,
              userMessage: 'Something went wrong',
              retryable: true
            }
          };
      }
    }
    
    // Unknown errors
    return {
      success: false,
      error: {
        type: 'UNKNOWN_ERROR',
        message: error.message || 'An unexpected error occurred',
        userMessage: 'Something went wrong',
        retryable: true
      }
    };
  }
}
13.2 Error Display Components
jsx// ErrorBanner.jsx
function ErrorBanner({ error, onRetry, onDismiss }) {
  if (!error) return null;
  
  const getIcon = () => {
    switch (error.type) {
      case 'NETWORK_ERROR':
        return '📡';
      case 'AUTH_ERROR':
        return '🔒';
      case 'PERMISSION_ERROR':
        return '⛔';
      case 'NOT_FOUND':
        return '🔍';
      case 'SERVER_ERROR':
        return '⚠️';
      default:
        return '❌';
    }
  };
  
  return (
    <div className="error-banner" role="alert" aria-live="assertive">
      <div className="error-icon">{getIcon()}</div>
      <div className="error-content">
        <h3>{error.userMessage}</h3>
        <p>{error.message}</p>
      </div>
      {error.retryable && (
        <button className="retry-button" onClick={onRetry}>
          Retry
        </button>
      )}
      <button className="dismiss-button" onClick={onDismiss} aria-label="Dismiss error">
        ×
      </button>
    </div>
  );
}

14. Final Implementation Checklist
14.1 Pre-Development

 Review complete specification
 Set up development environment
 Configure version control (Git)
 Install dependencies (React, D3, etc.)
 Set up linting and formatting (ESLint, Prettier)
 Create initial file structure

14.2 Core Development

 Implement authentication initialization
 Create React context and state management
 Build API service layer
 Implement metrics calculator utilities
 Create reusable component library
 Build patient list view
 Build weekly overview with all metrics
 Implement daily drill-down view
 Create event detail expansion
 Implement all D3.js charts
 Add vital signs gauges
 Implement navigation and routing

14.3 Polish & Accessibility

 Add loading states and skeletons
 Implement error handling
 Add hover states and tooltips
 Implement animations and transitions
 Add keyboard navigation
 Add ARIA labels
 Test with screen readers
 Verify color contrast ratios
 Add focus indicators

14.4 Testing

 Write unit tests for utilities
 Write component tests
 Write integration tests
 Test responsive layouts
 Test keyboard navigation
 Test with assistive technologies
 Cross-browser testing
 Performance testing

14.5 Deployment

 Build production bundle
 Optimize assets
 Set up CDN for static files
 Configure environment variables
 Set up monitoring (Sentry, etc.)
 Deploy to staging
 User acceptance testing
 Deploy to production
 Monitor for errors


15. Glossary of Terms
AGP (Ambulatory Glucose Profile): Statistical summary of glucose patterns showing median, percentiles, and variability
CGM (Continuous Glucose Monitor): Device that measures glucose levels every 5 minutes
CV (Coefficient of Variation): Standard deviation divided by mean, expressed as percentage; measures glucose variability
FBS (Fasting Blood Sugar): Blood glucose level after 8+ hours of fasting
NAUC (Nocturnal Area Under Curve): Integrated glucose exposure during nighttime hours
TAR (Time Above Range): Percentage of time glucose is above target range (>180 mg/dL)
TBR (Time Below Range): Percentage of time glucose is below target range (<70 mg/dL)
TIR (Time in Range): Percentage of time glucose is within target range (70-180 mg/dL)

Document Version History
Version 2.0 - October 1, 2025

Complete specification for AI-assisted development
Added comprehensive testing guidelines
Included complete data schemas
Added security and deployment sections
Finalized all code examples


END OF SPECIFICATION