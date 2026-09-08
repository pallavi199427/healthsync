--
-- PostgreSQL database dump
--

\restrict jhXJ92q3gmSDF11a15kToqh4FvS5RO6Y6caKUEiJn9fff7aDEiAbfVHQbHrvF9x

-- Dumped from database version 16.13 (Ubuntu 16.13-1.pgdg22.04+1)
-- Dumped by pg_dump version 16.13 (Ubuntu 16.13-1.pgdg22.04+1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

-- *not* creating schema, since initdb creates it


--
-- Name: create_default_milestones_for_user(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_default_milestones_for_user() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    INSERT INTO journey_milestones (user_id, user_plan_id, milestone_key, title, description, kind, sort_order, status)
    VALUES
        (NEW.user_id, NEW.id, 'plan_subscribed', 'Plan Subscribed', 'Your reversal plan', 'subscription', 1, 'LOCKED'),
        (NEW.user_id, NEW.id, 'welcome_call', 'Welcome Call', 'Orientation with Health Coach', 'call', 2, 'LOCKED'),
        (NEW.user_id, NEW.id, 'medical_diagnostic', 'Medical Diagnostics', 'Schedule your lab tests', 'diagnostic', 3, 'LOCKED'),
        (NEW.user_id, NEW.id, 'logistics', 'Hardware Logistics', 'Tracking your devices', 'logistics', 4, 'LOCKED'),
        (NEW.user_id, NEW.id, 'pairing', 'Device Integration', 'Pairing your hardware', 'pairing', 5, 'LOCKED'),
        (NEW.user_id, NEW.id, 'assessment', 'Bio-Assessment', 'Medical history questionnaire', 'assessment', 6, 'LOCKED'),
        (NEW.user_id, NEW.id, 'consultation', 'Care Team Consultations', 'DHA & Doctor meetings', 'consultation', 7, 'LOCKED'),
        (NEW.user_id, NEW.id, 'protocol', 'Protocol Active', 'Personalized reversal plan', 'protocol', 8, 'LOCKED')
    ON CONFLICT (user_id, milestone_key) DO NOTHING;
    RETURN NEW;
END;
$$;


--
-- Name: log_medication_change(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.log_medication_change() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    -- On INSERT
    IF (TG_OP = 'INSERT') THEN
        INSERT INTO medication_history (
            medication_record_id, user_id, medication_id, medication_name,
            dosage, frequency, medication_type, start_date, end_date,
            note, created_by, creator_id, role_id, progress, status,
            action_type, action_by
        ) VALUES (
            NEW.id, NEW.user_id, NEW.medication_id, NEW.medication_name,
            NEW.dosage, NEW.frequency, NEW.medication_type, NEW.start_date, NEW.end_date,
            NEW.note, NEW.created_by, NEW.creator_id, NEW.role_id, NEW.progress, NEW.status,
            'created', NEW.created_by
        );
        RETURN NEW;
    END IF;

    -- On UPDATE
    IF (TG_OP = 'UPDATE') THEN
        -- Determine action type
        DECLARE
            action_type_val VARCHAR(20);
        BEGIN
            IF (OLD.status = 1 AND NEW.status = 0) THEN
                action_type_val := 'stopped';
            ELSIF (OLD.status = 0 AND NEW.status = 1) THEN
                action_type_val := 'reactivated';
            ELSIF (OLD.is_paused = FALSE AND NEW.is_paused = TRUE) THEN
                action_type_val := 'paused';
            ELSIF (OLD.is_paused = TRUE AND NEW.is_paused = FALSE) THEN
                action_type_val := 'resumed';
            ELSE
                action_type_val := 'updated';
            END IF;

            INSERT INTO medication_history (
                medication_record_id, user_id, medication_id, medication_name,
                dosage, frequency, medication_type, start_date, end_date,
                note, created_by, creator_id, role_id, progress, status,
                action_type, action_reason, action_by
            ) VALUES (
                NEW.id, NEW.user_id, NEW.medication_id, NEW.medication_name,
                NEW.dosage, NEW.frequency, NEW.medication_type, NEW.start_date, NEW.end_date,
                NEW.note, NEW.created_by, NEW.creator_id, NEW.role_id, NEW.progress, NEW.status,
                action_type_val, NEW.stopped_reason, COALESCE(NEW.stopped_by, NEW.created_by)
            );
        END;
        RETURN NEW;
    END IF;

    RETURN NULL;
END;
$$;


--
-- Name: notify_new_meal(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notify_new_meal() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    PERFORM pg_notify('new_meal', row_to_json(NEW)::text);
    RETURN NEW;
END;
$$;


--
-- Name: validate_meal_user_id(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.validate_meal_user_id() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    url_user_id TEXT;
BEGIN
    -- Only validate if image_url is provided and contains the expected pattern
    IF NEW.image_url IS NOT NULL AND NEW.image_url ~ 'food_log/\d+/' THEN
        -- Extract user_id from image_url pattern: food_log/{user_id}/{filename}
        url_user_id := substring(NEW.image_url from 'food_log/(\d+)/');
        
        -- Check if extracted user_id matches the meal's user_id
        IF url_user_id IS NOT NULL AND url_user_id::INTEGER != NEW.user_id THEN
            RAISE EXCEPTION 'User ID mismatch: meal user_id=% but image_url contains user_id=%', 
                NEW.user_id, url_user_id;
        END IF;
    END IF;
    
    RETURN NEW;
END;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: api_sync_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.api_sync_log (
    id integer NOT NULL,
    user_id integer,
    sync_type character varying(50) NOT NULL,
    sync_status character varying(50) NOT NULL,
    records_synced integer DEFAULT 0,
    error_message text,
    sync_started_at timestamp with time zone DEFAULT now(),
    sync_completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: TABLE api_sync_log; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.api_sync_log IS 'Tracks synchronization operations with Revival365 API';


--
-- Name: api_sync_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.api_sync_log_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: api_sync_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.api_sync_log_id_seq OWNED BY public.api_sync_log.id;


--
-- Name: audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_log (
    id bigint NOT NULL,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    actor text NOT NULL,
    action text NOT NULL,
    resource_type text,
    resource_id text,
    metadata jsonb,
    ip_address text
);


--
-- Name: audit_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: audit_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.audit_log_id_seq OWNED BY public.audit_log.id;


--
-- Name: blood_tests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.blood_tests (
    id integer NOT NULL,
    user_id integer NOT NULL,
    user_plan_id integer NOT NULL,
    test_sequence integer DEFAULT 1 NOT NULL,
    vendor_name text NOT NULL,
    vendor_order_id text,
    vendor_user_id text,
    plan_name text,
    test_panel jsonb,
    status text DEFAULT 'order_placed'::text NOT NULL,
    scheduled_at timestamp with time zone,
    collected_at timestamp with time zone,
    collection_address jsonb,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: blood_tests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.blood_tests_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: blood_tests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.blood_tests_id_seq OWNED BY public.blood_tests.id;


--
-- Name: body_metrics; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.body_metrics (
    id integer NOT NULL,
    user_id integer NOT NULL,
    measured_date date NOT NULL,
    weight numeric(5,2),
    height numeric(5,2),
    neck_circumference numeric(5,2),
    waist_circumference numeric(5,2),
    hip_circumference numeric(5,2),
    bmi numeric(5,2),
    body_fat_percentage numeric(5,2),
    gender character varying(10),
    notes text,
    recorded_by character varying(255),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    vfa_cm2 numeric(6,1),
    vfa_risk_category character varying(50),
    vfa_formula_used character varying(100),
    age integer
);


--
-- Name: TABLE body_metrics; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.body_metrics IS 'Tracks body measurements including weight, height, circumferences, BMI, and body fat percentage';


--
-- Name: COLUMN body_metrics.bmi; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.body_metrics.bmi IS 'Body Mass Index = weight(kg) / (height(m))^2';


--
-- Name: COLUMN body_metrics.body_fat_percentage; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.body_metrics.body_fat_percentage IS 'Calculated using US Navy body fat formula based on gender and circumferences';


--
-- Name: body_metrics_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.body_metrics_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: body_metrics_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.body_metrics_id_seq OWNED BY public.body_metrics.id;


--
-- Name: body_temperature_points; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.body_temperature_points (
    user_id integer NOT NULL,
    start_ts timestamp with time zone NOT NULL,
    end_ts timestamp with time zone NOT NULL,
    celsius double precision NOT NULL,
    source text,
    device_id text,
    updated_at timestamp with time zone NOT NULL
);


--
-- Name: bp_points; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bp_points (
    user_id integer NOT NULL,
    start_ts timestamp with time zone NOT NULL,
    end_ts timestamp with time zone NOT NULL,
    sbp_mmhg double precision,
    dbp_mmhg double precision,
    source text,
    device_id text,
    updated_at timestamp with time zone NOT NULL
);


--
-- Name: cgm_points; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cgm_points (
    user_id integer NOT NULL,
    ts timestamp with time zone NOT NULL,
    mgdl double precision NOT NULL,
    trend smallint,
    status text,
    sensor_serial text,
    source text,
    device_id text,
    updated_at timestamp with time zone NOT NULL,
    id integer NOT NULL
);


--
-- Name: cgm_points_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.cgm_points_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: cgm_points_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.cgm_points_id_seq OWNED BY public.cgm_points.id;


--
-- Name: cgm_sensors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cgm_sensors (
    user_id integer NOT NULL,
    sensor_serial text NOT NULL,
    device_id text,
    vendor text,
    paired_at timestamp with time zone NOT NULL,
    paired_tz text,
    expires_at timestamp with time zone NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    device_type text DEFAULT 'CGM'::text NOT NULL,
    session_started_at timestamp with time zone
);


--
-- Name: COLUMN cgm_sensors.device_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.cgm_sensors.device_type IS 'Type of device (e.g., CGM, BLE) - used in Devices History UI';


--
-- Name: COLUMN cgm_sensors.session_started_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.cgm_sensors.session_started_at IS 'When the current session began (may differ from initial pairing)';


--
-- Name: clinical_alerts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.clinical_alerts (
    id bigint NOT NULL,
    user_id integer NOT NULL,
    alert_type text NOT NULL,
    severity text DEFAULT 'info'::text NOT NULL,
    title text NOT NULL,
    message text NOT NULL,
    evidence_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    evidence_fingerprint text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    assigned_to text,
    triggered_at timestamp with time zone DEFAULT now() NOT NULL,
    acknowledged_at timestamp with time zone,
    resolved_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    reviewed_by text,
    reviewed_at timestamp with time zone,
    review_reason text,
    CONSTRAINT clinical_alerts_severity_check CHECK ((severity = ANY (ARRAY['info'::text, 'warning'::text, 'urgent'::text, 'emergency'::text]))),
    CONSTRAINT clinical_alerts_status_check CHECK ((status = ANY (ARRAY['active'::text, 'acknowledged'::text, 'resolved'::text, 'dismissed'::text])))
);


--
-- Name: clinical_alerts_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.clinical_alerts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: clinical_alerts_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.clinical_alerts_id_seq OWNED BY public.clinical_alerts.id;


--
-- Name: daily_checks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.daily_checks (
    id integer NOT NULL,
    user_id integer NOT NULL,
    check_date date DEFAULT CURRENT_DATE NOT NULL,
    checked boolean DEFAULT false NOT NULL,
    checked_at timestamp with time zone
);


--
-- Name: daily_checks_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.daily_checks_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: daily_checks_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.daily_checks_id_seq OWNED BY public.daily_checks.id;


--
-- Name: daily_metrics; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.daily_metrics (
    user_id integer NOT NULL,
    date_yyyymmdd integer NOT NULL,
    carbs_total_g double precision,
    distance_total_m double precision,
    energy_expended_active_kcal double precision,
    energy_expended_basal_kcal double precision,
    energy_expended_total_kcal double precision,
    energy_intake_total_kcal double precision,
    fat_total_g double precision,
    fiber_total_g double precision,
    meal_count double precision,
    protein_total_g double precision,
    sat_fat_total_g double precision,
    steps_total double precision,
    stress_index double precision,
    sugar_total_g double precision,
    unsat_fat_total_g double precision,
    updated_at timestamp with time zone,
    activity_score integer,
    calories_spent integer,
    hrv integer,
    rhr integer,
    heart_rate_latest integer,
    hrr integer,
    heart_rate_max integer,
    heart_rate_min integer,
    sleep_total_minutes integer,
    sleep_deep_minutes integer,
    sleep_light_minutes integer,
    sleep_rem_minutes integer,
    sleep_score integer,
    systolic_bp integer,
    diastolic_bp integer,
    spo2 integer,
    ehba1c_value double precision,
    glucose_value double precision,
    fbs_value double precision,
    glucose_high jsonb,
    glucose_low jsonb,
    insulin_sensitivity double precision,
    insulin_production double precision,
    gss_day double precision,
    gss_night double precision,
    pai_score integer,
    days_to_reversal integer,
    cgm_days_left integer,
    photo_pending_count integer DEFAULT 0,
    version integer DEFAULT 1,
    temperature double precision
);


--
-- Name: fitness_band_batteries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fitness_band_batteries (
    user_id integer NOT NULL,
    band_serial text NOT NULL,
    ts bigint NOT NULL,
    level_percent double precision NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    CONSTRAINT fitness_band_batteries_level_percent_check CHECK (((level_percent >= (0)::double precision) AND (level_percent <= (100)::double precision)))
);


--
-- Name: fitness_bands; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fitness_bands (
    user_id integer NOT NULL,
    band_serial text NOT NULL,
    name text,
    device_id text,
    vendor text,
    paired_at timestamp with time zone NOT NULL,
    paired_tz text,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    device_type text DEFAULT 'BLE'::text NOT NULL,
    session_started_at timestamp with time zone,
    expires_at timestamp with time zone
);


--
-- Name: COLUMN fitness_bands.device_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.fitness_bands.device_type IS 'Type of device (e.g., BLE, WiFi) - used in Devices History UI';


--
-- Name: COLUMN fitness_bands.session_started_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.fitness_bands.session_started_at IS 'When the current session began (may differ from initial pairing)';


--
-- Name: COLUMN fitness_bands.expires_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.fitness_bands.expires_at IS 'Optional expiration date for subscription or warranty';


--
-- Name: devices_history; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.devices_history AS
 SELECT cgm_sensors.user_id,
    cgm_sensors.paired_at AS mapped_at,
    cgm_sensors.device_type AS name,
    cgm_sensors.sensor_serial AS id,
    COALESCE(cgm_sensors.session_started_at, cgm_sensors.paired_at) AS session_started_at,
    cgm_sensors.expires_at,
    cgm_sensors.status,
    cgm_sensors.created_at,
    cgm_sensors.updated_at,
    'cgm'::text AS table_source,
    NULL::double precision AS battery_level,
    NULL::timestamp with time zone AS battery_updated_at
   FROM public.cgm_sensors
UNION ALL
 SELECT fb.user_id,
    fb.paired_at AS mapped_at,
    fb.device_type AS name,
    fb.band_serial AS id,
    COALESCE(fb.session_started_at, fb.paired_at) AS session_started_at,
    fb.expires_at,
    fb.status,
    fb.created_at,
    fb.updated_at,
    'fitness_band'::text AS table_source,
    latest_battery.level_percent AS battery_level,
    to_timestamp((latest_battery.ts)::double precision) AS battery_updated_at
   FROM (public.fitness_bands fb
     LEFT JOIN LATERAL ( SELECT fitness_band_batteries.level_percent,
            fitness_band_batteries.ts
           FROM public.fitness_band_batteries
          WHERE ((fitness_band_batteries.user_id = fb.user_id) AND (fitness_band_batteries.band_serial = fb.band_serial))
          ORDER BY fitness_band_batteries.ts DESC
         LIMIT 1) latest_battery ON (true))
  ORDER BY 2 DESC;


--
-- Name: distance_points; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.distance_points (
    user_id integer NOT NULL,
    start_ts timestamp with time zone NOT NULL,
    end_ts timestamp with time zone NOT NULL,
    meters double precision NOT NULL,
    source text,
    device_id text,
    updated_at timestamp with time zone NOT NULL
);


--
-- Name: energy_points; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.energy_points (
    user_id integer NOT NULL,
    start_ts timestamp with time zone NOT NULL,
    end_ts timestamp with time zone NOT NULL,
    kcal double precision,
    source text,
    device_id text,
    updated_at timestamp with time zone NOT NULL,
    "basalEnergyBurned" bigint
);


--
-- Name: exclusion_criteria; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.exclusion_criteria (
    id integer NOT NULL,
    category_id integer NOT NULL,
    criteria_key text NOT NULL,
    criteria_name text NOT NULL,
    description text,
    severity text DEFAULT 'high'::text NOT NULL,
    display_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: exclusion_criteria_categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.exclusion_criteria_categories (
    id integer NOT NULL,
    category_key text NOT NULL,
    category_name text NOT NULL,
    description text,
    display_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: exclusion_criteria_categories_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.exclusion_criteria_categories_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: exclusion_criteria_categories_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.exclusion_criteria_categories_id_seq OWNED BY public.exclusion_criteria_categories.id;


--
-- Name: exclusion_criteria_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.exclusion_criteria_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: exclusion_criteria_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.exclusion_criteria_id_seq OWNED BY public.exclusion_criteria.id;


--
-- Name: food_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.food_log (
    id integer NOT NULL,
    user_id integer NOT NULL,
    meal_id text,
    original_filename text NOT NULL,
    s3_key text NOT NULL,
    s3_url text NOT NULL,
    file_size_bytes bigint,
    content_type text,
    upload_status text DEFAULT 'uploaded'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT food_log_upload_status_check CHECK ((upload_status = ANY (ARRAY['uploaded'::text, 'linked'::text, 'orphaned'::text, 'deleted'::text])))
);


--
-- Name: TABLE food_log; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.food_log IS 'Tracks all food photo uploads to S3 with metadata';


--
-- Name: COLUMN food_log.user_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.food_log.user_id IS 'User who uploaded the photo';


--
-- Name: COLUMN food_log.meal_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.food_log.meal_id IS 'Meal ID this photo is linked to (NULL if not yet linked)';


--
-- Name: COLUMN food_log.original_filename; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.food_log.original_filename IS 'Original filename from user upload';


--
-- Name: COLUMN food_log.s3_key; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.food_log.s3_key IS 'S3 key/path: food_log/{user_id}/{uuid}.jpg';


--
-- Name: COLUMN food_log.s3_url; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.food_log.s3_url IS 'Full S3 URL for accessing the photo';


--
-- Name: COLUMN food_log.file_size_bytes; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.food_log.file_size_bytes IS 'File size in bytes';


--
-- Name: COLUMN food_log.content_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.food_log.content_type IS 'MIME type (e.g., image/jpeg)';


--
-- Name: COLUMN food_log.upload_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.food_log.upload_status IS 'Status: uploaded, linked, orphaned, deleted';


--
-- Name: food_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.food_log_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: food_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.food_log_id_seq OWNED BY public.food_log.id;


--
-- Name: heart_rate_points; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.heart_rate_points (
    user_id integer NOT NULL,
    start_ts timestamp with time zone NOT NULL,
    end_ts timestamp with time zone NOT NULL,
    bpm double precision NOT NULL,
    source text,
    device_id text,
    updated_at timestamp with time zone NOT NULL
);


--
-- Name: hrv_sdnn_points; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hrv_sdnn_points (
    user_id integer NOT NULL,
    start_ts timestamp with time zone NOT NULL,
    end_ts timestamp with time zone NOT NULL,
    sdnn_ms double precision NOT NULL,
    source text,
    device_id text,
    updated_at timestamp with time zone NOT NULL
);


--
-- Name: journey_milestones; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.journey_milestones (
    id integer NOT NULL,
    user_id integer NOT NULL,
    user_plan_id integer NOT NULL,
    milestone_key text NOT NULL,
    title text NOT NULL,
    description text,
    kind text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    status text DEFAULT 'LOCKED'::text NOT NULL,
    meta jsonb DEFAULT '{}'::jsonb,
    unlocked_at timestamp with time zone,
    action_taken_at timestamp with time zone,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    phase text DEFAULT 'onboarding'::text NOT NULL,
    updated_by text,
    audit_reason text
);


--
-- Name: journey_milestones_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.journey_milestones_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: journey_milestones_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.journey_milestones_id_seq OWNED BY public.journey_milestones.id;


--
-- Name: kit_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kit_orders (
    id integer NOT NULL,
    user_id integer NOT NULL,
    user_plan_id integer NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    is_replacement boolean DEFAULT false NOT NULL,
    courier_name text,
    tracking_number text,
    tracking_url text,
    address_snapshot jsonb,
    dispatched_at timestamp with time zone,
    delivered_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: kit_orders_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.kit_orders_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: kit_orders_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.kit_orders_id_seq OWNED BY public.kit_orders.id;


--
-- Name: lab_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lab_reports (
    id integer NOT NULL,
    user_id integer NOT NULL,
    blood_test_id integer NOT NULL,
    report_type text DEFAULT 'full'::text NOT NULL,
    report_url text,
    raw_results jsonb,
    hba1c numeric(5,2),
    fasting_glucose numeric(6,2),
    uploaded_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: lab_reports_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.lab_reports_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: lab_reports_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.lab_reports_id_seq OWNED BY public.lab_reports.id;


--
-- Name: lifestyle_info; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lifestyle_info (
    id integer NOT NULL,
    user_id integer NOT NULL,
    wake_time time without time zone,
    sleep_time time without time zone,
    work_start_time time without time zone,
    work_end_time time without time zone,
    diet_preferences text[],
    allergies_intolerances text,
    activity_level character varying(50),
    recorded_by character varying(255),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: TABLE lifestyle_info; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.lifestyle_info IS 'Stores patient lifestyle information including sleep schedule, work hours, diet preferences, and activity level';


--
-- Name: COLUMN lifestyle_info.diet_preferences; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.lifestyle_info.diet_preferences IS 'Array of diet preferences: vegetarian, non_vegetarian, eggitarian, vegan';


--
-- Name: COLUMN lifestyle_info.activity_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.lifestyle_info.activity_level IS 'Physical activity level: sedentary, light, moderate, active';


--
-- Name: lifestyle_info_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.lifestyle_info_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: lifestyle_info_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.lifestyle_info_id_seq OWNED BY public.lifestyle_info.id;


--
-- Name: medication_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.medication_history (
    id integer NOT NULL,
    medication_record_id integer NOT NULL,
    user_id integer NOT NULL,
    medication_id integer,
    medication_name character varying(255) NOT NULL,
    dosage character varying(100),
    frequency character varying(100),
    medication_type character varying(50) NOT NULL,
    start_date date,
    end_date date,
    note text,
    created_by character varying(255),
    creator_id integer,
    role_id integer,
    progress character varying(50),
    status integer,
    action_type character varying(20) NOT NULL,
    action_reason text,
    action_by character varying(255),
    action_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: TABLE medication_history; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.medication_history IS 'Tracks all changes to medications including creation, updates, stops, reactivations, pauses, and resumes';


--
-- Name: COLUMN medication_history.action_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.medication_history.action_type IS 'Type of action: created, updated, stopped, reactivated, paused, resumed';


--
-- Name: COLUMN medication_history.action_reason; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.medication_history.action_reason IS 'Reason for stopping, pausing, or changing medication';


--
-- Name: medication_history_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.medication_history_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: medication_history_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.medication_history_id_seq OWNED BY public.medication_history.id;


--
-- Name: medications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.medications (
    id integer NOT NULL,
    user_id integer NOT NULL,
    medication_id integer,
    medication_name character varying(255) NOT NULL,
    dosage character varying(100),
    frequency character varying(50),
    medication_type character varying(100),
    start_date date,
    end_date date,
    note text,
    created_by character varying(255),
    creator_id integer,
    role_id integer,
    progress character varying(100),
    status integer DEFAULT 1,
    api_created_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    synced_at timestamp with time zone DEFAULT now(),
    is_user_created boolean DEFAULT false,
    stopped_reason text,
    stopped_at timestamp without time zone,
    stopped_by character varying(255),
    is_paused boolean DEFAULT false,
    paused_reason text,
    paused_at timestamp without time zone,
    paused_by character varying(255),
    pause_until date,
    updated_by text,
    audit_reason text,
    is_deleted boolean DEFAULT false NOT NULL,
    deleted_by text,
    deleted_at timestamp with time zone
);


--
-- Name: TABLE medications; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.medications IS 'Stores patient medication records from Revival365 API';


--
-- Name: medications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.medications_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: medications_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.medications_id_seq OWNED BY public.medications.id;


--
-- Name: nutrition_meal_nutrients; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.nutrition_meal_nutrients (
    user_id integer NOT NULL,
    meal_id text NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    calories integer,
    carbs_g numeric,
    fiber_g numeric,
    sugar_g numeric,
    protein_g numeric,
    fat_g numeric,
    sat_fat_g numeric,
    unsat_fat_g numeric,
    recommendations jsonb,
    calorie_range jsonb,
    service text,
    food_items jsonb
);


--
-- Name: COLUMN nutrition_meal_nutrients.food_items; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.nutrition_meal_nutrients.food_items IS 'Array of individual food items from AI analysis with name, calories, grams, confidence, etc.';


--
-- Name: nutrition_meals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.nutrition_meals (
    user_id integer NOT NULL,
    meal_id text NOT NULL,
    ts timestamp with time zone NOT NULL,
    tag text,
    image_url text,
    note text,
    updated_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    photo_status text,
    processed boolean DEFAULT false,
    status text DEFAULT 'pending'::text
);


--
-- Name: patient_clinical_problems; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.patient_clinical_problems (
    id bigint NOT NULL,
    user_id integer NOT NULL,
    problem_key text NOT NULL,
    problem_name text NOT NULL,
    status text DEFAULT 'suspected'::text NOT NULL,
    severity text DEFAULT 'info'::text NOT NULL,
    source text DEFAULT 'system'::text NOT NULL,
    evidence_json jsonb DEFAULT '{}'::jsonb NOT NULL,
    review_status text DEFAULT 'pending'::text NOT NULL,
    reviewed_by text,
    reviewed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    review_reason text,
    CONSTRAINT patient_clinical_problems_review_status_check CHECK ((review_status = ANY (ARRAY['pending'::text, 'accepted'::text, 'dismissed'::text]))),
    CONSTRAINT patient_clinical_problems_severity_check CHECK ((severity = ANY (ARRAY['info'::text, 'warning'::text, 'urgent'::text, 'critical'::text]))),
    CONSTRAINT patient_clinical_problems_source_check CHECK ((source = ANY (ARRAY['report'::text, 'questionnaire'::text, 'cgm'::text, 'doctor'::text, 'system'::text]))),
    CONSTRAINT patient_clinical_problems_status_check CHECK ((status = ANY (ARRAY['suspected'::text, 'active'::text, 'resolved'::text, 'ruled_out'::text])))
);


--
-- Name: patient_clinical_problems_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.patient_clinical_problems_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: patient_clinical_problems_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.patient_clinical_problems_id_seq OWNED BY public.patient_clinical_problems.id;


--
-- Name: patient_notes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.patient_notes (
    id integer NOT NULL,
    user_id integer NOT NULL,
    note_type character varying(50) DEFAULT 'general'::character varying,
    title character varying(255),
    content text NOT NULL,
    tags character varying(255),
    priority character varying(20) DEFAULT 'normal'::character varying,
    created_by character varying(255) NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    updated_by character varying(255),
    updated_at timestamp with time zone,
    is_deleted boolean DEFAULT false,
    deleted_by character varying(255),
    deleted_at timestamp with time zone
);


--
-- Name: patient_notes_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.patient_notes_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: patient_notes_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.patient_notes_id_seq OWNED BY public.patient_notes.id;


--
-- Name: patient_phase_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.patient_phase_history (
    id integer NOT NULL,
    user_id integer NOT NULL,
    from_phase smallint,
    to_phase smallint NOT NULL,
    from_status text,
    to_status text NOT NULL,
    reason text NOT NULL,
    changed_by text NOT NULL,
    score_at_change smallint,
    notes text,
    changed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: patient_phase_history_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.patient_phase_history_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: patient_phase_history_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.patient_phase_history_id_seq OWNED BY public.patient_phase_history.id;


--
-- Name: patient_phase_tracking; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.patient_phase_tracking (
    id integer NOT NULL,
    user_id integer NOT NULL,
    current_phase smallint DEFAULT 1 NOT NULL,
    phase_status text DEFAULT 'AWAITING_DATA'::text NOT NULL,
    phase_started_at timestamp with time zone DEFAULT now() NOT NULL,
    phase_deadline_at timestamp with time zone,
    data_tier text DEFAULT 'COLD_START'::text NOT NULL,
    cgm_days_available smallint DEFAULT 0,
    last_lab_hba1c numeric(4,2),
    last_lab_hba1c_date date,
    personalized_targets jsonb DEFAULT '{}'::jsonb NOT NULL,
    baseline_locked boolean DEFAULT false NOT NULL,
    reversal_score smallint DEFAULT 0 NOT NULL,
    score_breakdown jsonb DEFAULT '{}'::jsonb NOT NULL,
    last_evaluated_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT patient_phase_tracking_current_phase_check CHECK (((current_phase >= 1) AND (current_phase <= 4))),
    CONSTRAINT patient_phase_tracking_data_tier_check CHECK ((data_tier = ANY (ARRAY['COLD_START'::text, 'PARTIAL'::text, 'EVALUABLE'::text, 'RICHLY_MONITORED'::text]))),
    CONSTRAINT patient_phase_tracking_phase_status_check CHECK ((phase_status = ANY (ARRAY['AWAITING_DATA'::text, 'ON_TRACK'::text, 'FAST_TRACK'::text, 'LAGGING'::text, 'STALLED'::text, 'CRITERIA_MET'::text]))),
    CONSTRAINT patient_phase_tracking_reversal_score_check CHECK (((reversal_score >= 0) AND (reversal_score <= 100)))
);


--
-- Name: patient_phase_tracking_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.patient_phase_tracking_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: patient_phase_tracking_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.patient_phase_tracking_id_seq OWNED BY public.patient_phase_tracking.id;


--
-- Name: payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payments (
    id integer NOT NULL,
    user_id integer NOT NULL,
    user_plan_id integer NOT NULL,
    razorpay_order_id text,
    razorpay_payment_id text,
    razorpay_signature text,
    amount_inr numeric(10,2) NOT NULL,
    payment_method text,
    status text DEFAULT 'created'::text NOT NULL,
    raw_webhook jsonb,
    paid_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    note text
);


--
-- Name: payments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.payments_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: payments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.payments_id_seq OWNED BY public.payments.id;


--
-- Name: plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.plans (
    id integer NOT NULL,
    name text NOT NULL,
    duration_days integer DEFAULT 30 NOT NULL,
    price_inr numeric(10,2) DEFAULT 0 NOT NULL,
    features jsonb DEFAULT '[]'::jsonb NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: plans_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.plans_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: plans_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.plans_id_seq OWNED BY public.plans.id;


--
-- Name: protocol_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.protocol_records (
    id integer NOT NULL,
    patient_name text NOT NULL,
    patient_id text NOT NULL,
    generated_at timestamp with time zone DEFAULT now() NOT NULL,
    enhanced_baseline jsonb NOT NULL,
    complete_protocol jsonb NOT NULL,
    weekly_progression jsonb NOT NULL,
    doctor_decisions jsonb NOT NULL,
    program_config jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: protocol_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.protocol_records_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: protocol_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.protocol_records_id_seq OWNED BY public.protocol_records.id;


--
-- Name: questionnaire_questions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.questionnaire_questions (
    id integer NOT NULL,
    question_id integer NOT NULL,
    topic_id integer,
    description text NOT NULL,
    optional_type character varying(50),
    optionals text,
    question_order integer,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    is_mandatory boolean DEFAULT false,
    metadata jsonb
);


--
-- Name: TABLE questionnaire_questions; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.questionnaire_questions IS 'Stores questionnaire questions with metadata';


--
-- Name: questionnaire_questions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.questionnaire_questions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: questionnaire_questions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.questionnaire_questions_id_seq OWNED BY public.questionnaire_questions.id;


--
-- Name: questionnaire_responses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.questionnaire_responses (
    id integer NOT NULL,
    user_id integer NOT NULL,
    question_id integer NOT NULL,
    answer_id integer,
    answer text,
    dha_id integer,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    synced_at timestamp with time zone DEFAULT now(),
    session_id uuid
);


--
-- Name: TABLE questionnaire_responses; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.questionnaire_responses IS 'Stores patient answers to questionnaire questions';


--
-- Name: questionnaire_responses_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.questionnaire_responses_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: questionnaire_responses_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.questionnaire_responses_id_seq OWNED BY public.questionnaire_responses.id;


--
-- Name: questionnaire_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.questionnaire_sessions (
    session_id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id integer NOT NULL,
    status character varying(50) DEFAULT 'DRAFT'::character varying,
    started_at timestamp with time zone DEFAULT now(),
    completed_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: questionnaire_topics; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.questionnaire_topics (
    id integer NOT NULL,
    topic_id integer NOT NULL,
    topic_name character varying(255) NOT NULL,
    topic_order integer,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: TABLE questionnaire_topics; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.questionnaire_topics IS 'Stores questionnaire topic categories';


--
-- Name: questionnaire_topics_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.questionnaire_topics_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: questionnaire_topics_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.questionnaire_topics_id_seq OWNED BY public.questionnaire_topics.id;


--
-- Name: resp_rate_points; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.resp_rate_points (
    user_id integer NOT NULL,
    start_ts timestamp with time zone NOT NULL,
    end_ts timestamp with time zone NOT NULL,
    breaths_per_min double precision NOT NULL,
    source text,
    device_id text,
    updated_at timestamp with time zone NOT NULL
);


--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations (
    version integer NOT NULL,
    name character varying(255) NOT NULL,
    applied_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: sleep_segments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sleep_segments (
    user_id integer NOT NULL,
    start_ts timestamp with time zone NOT NULL,
    end_ts timestamp with time zone NOT NULL,
    stage text NOT NULL,
    source text,
    device_id text,
    updated_at timestamp with time zone NOT NULL
);


--
-- Name: spo2_points; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.spo2_points (
    user_id integer NOT NULL,
    start_ts timestamp with time zone NOT NULL,
    end_ts timestamp with time zone NOT NULL,
    percent double precision NOT NULL,
    source text,
    device_id text,
    updated_at timestamp with time zone NOT NULL
);


--
-- Name: staff; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.staff (
    id integer NOT NULL,
    email text NOT NULL,
    password_hash text NOT NULL,
    full_name text,
    role text DEFAULT 'doctor'::text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    calendar_id character varying(500)
);


--
-- Name: staff_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.staff_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: staff_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.staff_id_seq OWNED BY public.staff.id;


--
-- Name: steps_points; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.steps_points (
    user_id integer NOT NULL,
    start_ts timestamp with time zone NOT NULL,
    end_ts timestamp with time zone NOT NULL,
    steps integer NOT NULL,
    source text,
    device_id text,
    updated_at timestamp with time zone NOT NULL
);


--
-- Name: user_eligibility_summary; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_eligibility_summary (
    id integer NOT NULL,
    user_id integer NOT NULL,
    user_plan_id integer,
    is_eligible boolean DEFAULT false NOT NULL,
    eligibility_status text DEFAULT 'pending'::text NOT NULL,
    total_exclusion_criteria_found integer DEFAULT 0 NOT NULL,
    critical_exclusions integer DEFAULT 0 NOT NULL,
    high_severity_exclusions integer DEFAULT 0 NOT NULL,
    decided_by text,
    decided_at timestamp with time zone,
    decision_notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: user_eligibility_summary_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.user_eligibility_summary_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: user_eligibility_summary_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.user_eligibility_summary_id_seq OWNED BY public.user_eligibility_summary.id;


--
-- Name: user_exclusion_status; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_exclusion_status (
    id integer NOT NULL,
    user_id integer NOT NULL,
    user_plan_id integer,
    exclusion_criteria_id integer NOT NULL,
    identified_from text,
    questionnaire_response_id integer,
    status text DEFAULT 'identified'::text NOT NULL,
    reviewed_by text,
    reviewed_at timestamp with time zone,
    review_notes text,
    is_eligible boolean,
    exception_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: user_exclusion_status_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.user_exclusion_status_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: user_exclusion_status_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.user_exclusion_status_id_seq OWNED BY public.user_exclusion_status.id;


--
-- Name: user_plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_plans (
    id integer NOT NULL,
    user_id integer NOT NULL,
    plan_id integer NOT NULL,
    status text DEFAULT 'pending_payment'::text NOT NULL,
    started_at timestamp with time zone,
    expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    last_action_reason text
);


--
-- Name: user_plans_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.user_plans_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: user_plans_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.user_plans_id_seq OWNED BY public.user_plans.id;


--
-- Name: user_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_profiles (
    user_id integer NOT NULL,
    display_name text,
    email text,
    phone text,
    tz text,
    locale text,
    dob date,
    sex text,
    height_cm double precision,
    weight_kg double precision,
    avatar_url text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    first_name text,
    last_name text,
    address text,
    state text,
    city text,
    zipcode text,
    country text,
    age integer,
    is_diabetic integer,
    diabetic_duration text,
    is_on_insulin integer,
    is_on_medication integer,
    hba1c_value double precision,
    body_fat_percentage double precision,
    cutaneous_fat double precision,
    visceral_fat double precision,
    preferred_languages text,
    push_token text,
    doctor_code text,
    order_status integer,
    appointment_status integer,
    report_status integer,
    sample_collection_status integer,
    schedule_status integer,
    home_view_status integer,
    chat_user_status integer,
    webchat integer,
    mobilechat integer,
    appointment_datetime timestamp with time zone,
    plan_name text,
    plan_expiry_date date,
    delivery_status text,
    delivery_date date,
    note text,
    call_token text,
    device_type text,
    CONSTRAINT user_profiles_sex_check CHECK (((sex = ANY (ARRAY['male'::text, 'female'::text, 'other'::text, 'unknown'::text])) OR (sex IS NULL)))
);


--
-- Name: COLUMN user_profiles.first_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.user_profiles.first_name IS 'User first name from external API';


--
-- Name: COLUMN user_profiles.last_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.user_profiles.last_name IS 'User last name from external API';


--
-- Name: COLUMN user_profiles.is_diabetic; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.user_profiles.is_diabetic IS 'Diabetic status: 0=no, 1=yes';


--
-- Name: COLUMN user_profiles.hba1c_value; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.user_profiles.hba1c_value IS 'HbA1c test value for diabetes monitoring';


--
-- Name: COLUMN user_profiles.body_fat_percentage; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.user_profiles.body_fat_percentage IS 'Body fat percentage';


--
-- Name: COLUMN user_profiles.visceral_fat; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.user_profiles.visceral_fat IS 'Visceral fat measurement';


--
-- Name: COLUMN user_profiles.preferred_languages; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.user_profiles.preferred_languages IS 'Comma-separated list of preferred languages';


--
-- Name: COLUMN user_profiles.push_token; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.user_profiles.push_token IS 'FCM/push notification token';


--
-- Name: COLUMN user_profiles.call_token; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.user_profiles.call_token IS 'Token for authenticating user calls (e.g., video/voice call sessions)';


--
-- Name: COLUMN user_profiles.device_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.user_profiles.device_type IS 'Type of device used for calls (e.g., iOS, Android, Web, Desktop)';


--
-- Name: user_protocols; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_protocols (
    id integer NOT NULL,
    user_id integer,
    status character varying,
    created_by text,
    created_at timestamp with time zone,
    approved_by integer,
    approved_at timestamp with time zone,
    updated_at timestamp with time zone,
    user_protocol jsonb,
    dha_protocol jsonb,
    weekly_targets jsonb,
    updated_by text,
    audit_reason text,
    weekly_targets_updated_by text,
    weekly_targets_audit_reason text
);


--
-- Name: user_protocols_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.user_protocols_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: user_protocols_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.user_protocols_id_seq OWNED BY public.user_protocols.id;


--
-- Name: user_relationships; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_relationships (
    id integer NOT NULL,
    tracker_user_id integer NOT NULL,
    tracked_user_id integer NOT NULL,
    relationship_type text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT no_self_relationship CHECK ((tracker_user_id <> tracked_user_id))
);


--
-- Name: user_relationships_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.user_relationships_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: user_relationships_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.user_relationships_id_seq OWNED BY public.user_relationships.id;


--
-- Name: user_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_reports (
    id integer NOT NULL,
    user_id integer NOT NULL,
    report_json jsonb NOT NULL,
    generated_at timestamp with time zone DEFAULT now(),
    generated_by character varying(100),
    approved_at timestamp with time zone,
    approved_by character varying(100),
    report_comparison jsonb,
    report_xml text,
    report_date date
);


--
-- Name: user_reports_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.user_reports_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: user_reports_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.user_reports_id_seq OWNED BY public.user_reports.id;


--
-- Name: user_stream_cursors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_stream_cursors (
    user_id integer NOT NULL,
    stream_type text NOT NULL,
    last_ts_ingested timestamp with time zone,
    updated_at timestamp with time zone NOT NULL
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id integer NOT NULL,
    external_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    planexpiry timestamp with time zone,
    clinical_phenotype character varying(50),
    target_thresholds jsonb,
    clinical_targets_updated_by text,
    clinical_targets_audit_reason text,
    clinical_targets_updated_at timestamp with time zone,
    assigned_doctor_id integer,
    assigned_dha_id integer,
    pending_erasure_at timestamp with time zone,
    erasure_requested_by text
);


--
-- Name: api_sync_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_sync_log ALTER COLUMN id SET DEFAULT nextval('public.api_sync_log_id_seq'::regclass);


--
-- Name: audit_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log ALTER COLUMN id SET DEFAULT nextval('public.audit_log_id_seq'::regclass);


--
-- Name: blood_tests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blood_tests ALTER COLUMN id SET DEFAULT nextval('public.blood_tests_id_seq'::regclass);


--
-- Name: body_metrics id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.body_metrics ALTER COLUMN id SET DEFAULT nextval('public.body_metrics_id_seq'::regclass);


--
-- Name: cgm_points id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cgm_points ALTER COLUMN id SET DEFAULT nextval('public.cgm_points_id_seq'::regclass);


--
-- Name: clinical_alerts id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.clinical_alerts ALTER COLUMN id SET DEFAULT nextval('public.clinical_alerts_id_seq'::regclass);


--
-- Name: daily_checks id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.daily_checks ALTER COLUMN id SET DEFAULT nextval('public.daily_checks_id_seq'::regclass);


--
-- Name: exclusion_criteria id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exclusion_criteria ALTER COLUMN id SET DEFAULT nextval('public.exclusion_criteria_id_seq'::regclass);


--
-- Name: exclusion_criteria_categories id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exclusion_criteria_categories ALTER COLUMN id SET DEFAULT nextval('public.exclusion_criteria_categories_id_seq'::regclass);


--
-- Name: food_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.food_log ALTER COLUMN id SET DEFAULT nextval('public.food_log_id_seq'::regclass);


--
-- Name: journey_milestones id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.journey_milestones ALTER COLUMN id SET DEFAULT nextval('public.journey_milestones_id_seq'::regclass);


--
-- Name: kit_orders id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kit_orders ALTER COLUMN id SET DEFAULT nextval('public.kit_orders_id_seq'::regclass);


--
-- Name: lab_reports id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lab_reports ALTER COLUMN id SET DEFAULT nextval('public.lab_reports_id_seq'::regclass);


--
-- Name: lifestyle_info id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lifestyle_info ALTER COLUMN id SET DEFAULT nextval('public.lifestyle_info_id_seq'::regclass);


--
-- Name: medication_history id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.medication_history ALTER COLUMN id SET DEFAULT nextval('public.medication_history_id_seq'::regclass);


--
-- Name: medications id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.medications ALTER COLUMN id SET DEFAULT nextval('public.medications_id_seq'::regclass);


--
-- Name: patient_clinical_problems id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patient_clinical_problems ALTER COLUMN id SET DEFAULT nextval('public.patient_clinical_problems_id_seq'::regclass);


--
-- Name: patient_notes id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patient_notes ALTER COLUMN id SET DEFAULT nextval('public.patient_notes_id_seq'::regclass);


--
-- Name: patient_phase_history id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patient_phase_history ALTER COLUMN id SET DEFAULT nextval('public.patient_phase_history_id_seq'::regclass);


--
-- Name: patient_phase_tracking id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patient_phase_tracking ALTER COLUMN id SET DEFAULT nextval('public.patient_phase_tracking_id_seq'::regclass);


--
-- Name: payments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments ALTER COLUMN id SET DEFAULT nextval('public.payments_id_seq'::regclass);


--
-- Name: plans id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plans ALTER COLUMN id SET DEFAULT nextval('public.plans_id_seq'::regclass);


--
-- Name: protocol_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.protocol_records ALTER COLUMN id SET DEFAULT nextval('public.protocol_records_id_seq'::regclass);


--
-- Name: questionnaire_questions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.questionnaire_questions ALTER COLUMN id SET DEFAULT nextval('public.questionnaire_questions_id_seq'::regclass);


--
-- Name: questionnaire_responses id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.questionnaire_responses ALTER COLUMN id SET DEFAULT nextval('public.questionnaire_responses_id_seq'::regclass);


--
-- Name: questionnaire_topics id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.questionnaire_topics ALTER COLUMN id SET DEFAULT nextval('public.questionnaire_topics_id_seq'::regclass);


--
-- Name: staff id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff ALTER COLUMN id SET DEFAULT nextval('public.staff_id_seq'::regclass);


--
-- Name: user_eligibility_summary id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_eligibility_summary ALTER COLUMN id SET DEFAULT nextval('public.user_eligibility_summary_id_seq'::regclass);


--
-- Name: user_exclusion_status id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_exclusion_status ALTER COLUMN id SET DEFAULT nextval('public.user_exclusion_status_id_seq'::regclass);


--
-- Name: user_plans id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_plans ALTER COLUMN id SET DEFAULT nextval('public.user_plans_id_seq'::regclass);


--
-- Name: user_protocols id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_protocols ALTER COLUMN id SET DEFAULT nextval('public.user_protocols_id_seq'::regclass);


--
-- Name: user_relationships id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_relationships ALTER COLUMN id SET DEFAULT nextval('public.user_relationships_id_seq'::regclass);


--
-- Name: user_reports id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_reports ALTER COLUMN id SET DEFAULT nextval('public.user_reports_id_seq'::regclass);


--
-- Name: energy_points active_energy_points_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.energy_points
    ADD CONSTRAINT active_energy_points_pkey PRIMARY KEY (user_id, start_ts, end_ts);


--
-- Name: api_sync_log api_sync_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_sync_log
    ADD CONSTRAINT api_sync_log_pkey PRIMARY KEY (id);


--
-- Name: audit_log audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);


--
-- Name: blood_tests blood_tests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blood_tests
    ADD CONSTRAINT blood_tests_pkey PRIMARY KEY (id);


--
-- Name: body_metrics body_metrics_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.body_metrics
    ADD CONSTRAINT body_metrics_pkey PRIMARY KEY (id);


--
-- Name: body_temperature_points body_temperature_points_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.body_temperature_points
    ADD CONSTRAINT body_temperature_points_pkey PRIMARY KEY (user_id, start_ts, end_ts);


--
-- Name: bp_points bp_points_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bp_points
    ADD CONSTRAINT bp_points_pkey PRIMARY KEY (user_id, start_ts, end_ts);


--
-- Name: cgm_points cgm_points_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cgm_points
    ADD CONSTRAINT cgm_points_id_key UNIQUE (id);


--
-- Name: cgm_points cgm_points_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cgm_points
    ADD CONSTRAINT cgm_points_pkey PRIMARY KEY (user_id, ts);


--
-- Name: cgm_sensors cgm_sensors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cgm_sensors
    ADD CONSTRAINT cgm_sensors_pkey PRIMARY KEY (user_id, sensor_serial);


--
-- Name: clinical_alerts clinical_alerts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.clinical_alerts
    ADD CONSTRAINT clinical_alerts_pkey PRIMARY KEY (id);


--
-- Name: daily_checks daily_checks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.daily_checks
    ADD CONSTRAINT daily_checks_pkey PRIMARY KEY (id);


--
-- Name: daily_metrics daily_metrics_flat_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.daily_metrics
    ADD CONSTRAINT daily_metrics_flat_pkey PRIMARY KEY (user_id, date_yyyymmdd);


--
-- Name: distance_points distance_points_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.distance_points
    ADD CONSTRAINT distance_points_pkey PRIMARY KEY (user_id, start_ts, end_ts);


--
-- Name: exclusion_criteria_categories exclusion_criteria_categories_category_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exclusion_criteria_categories
    ADD CONSTRAINT exclusion_criteria_categories_category_key_key UNIQUE (category_key);


--
-- Name: exclusion_criteria_categories exclusion_criteria_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exclusion_criteria_categories
    ADD CONSTRAINT exclusion_criteria_categories_pkey PRIMARY KEY (id);


--
-- Name: exclusion_criteria exclusion_criteria_criteria_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exclusion_criteria
    ADD CONSTRAINT exclusion_criteria_criteria_key_key UNIQUE (criteria_key);


--
-- Name: exclusion_criteria exclusion_criteria_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exclusion_criteria
    ADD CONSTRAINT exclusion_criteria_pkey PRIMARY KEY (id);


--
-- Name: fitness_band_batteries fitness_band_batteries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fitness_band_batteries
    ADD CONSTRAINT fitness_band_batteries_pkey PRIMARY KEY (user_id, band_serial, ts);


--
-- Name: fitness_bands fitness_bands_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fitness_bands
    ADD CONSTRAINT fitness_bands_pkey PRIMARY KEY (user_id, band_serial);


--
-- Name: food_log food_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.food_log
    ADD CONSTRAINT food_log_pkey PRIMARY KEY (id);


--
-- Name: food_log food_log_s3_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.food_log
    ADD CONSTRAINT food_log_s3_key_key UNIQUE (s3_key);


--
-- Name: heart_rate_points heart_rate_points_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.heart_rate_points
    ADD CONSTRAINT heart_rate_points_pkey PRIMARY KEY (user_id, start_ts, end_ts);


--
-- Name: hrv_sdnn_points hrv_sdnn_points_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hrv_sdnn_points
    ADD CONSTRAINT hrv_sdnn_points_pkey PRIMARY KEY (user_id, start_ts, end_ts);


--
-- Name: journey_milestones journey_milestones_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.journey_milestones
    ADD CONSTRAINT journey_milestones_pkey PRIMARY KEY (id);


--
-- Name: kit_orders kit_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kit_orders
    ADD CONSTRAINT kit_orders_pkey PRIMARY KEY (id);


--
-- Name: lab_reports lab_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lab_reports
    ADD CONSTRAINT lab_reports_pkey PRIMARY KEY (id);


--
-- Name: lifestyle_info lifestyle_info_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lifestyle_info
    ADD CONSTRAINT lifestyle_info_pkey PRIMARY KEY (id);


--
-- Name: lifestyle_info lifestyle_info_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lifestyle_info
    ADD CONSTRAINT lifestyle_info_user_id_key UNIQUE (user_id);


--
-- Name: medication_history medication_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.medication_history
    ADD CONSTRAINT medication_history_pkey PRIMARY KEY (id);


--
-- Name: medications medications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.medications
    ADD CONSTRAINT medications_pkey PRIMARY KEY (id);


--
-- Name: medications medications_user_id_medication_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.medications
    ADD CONSTRAINT medications_user_id_medication_id_key UNIQUE (user_id, medication_id);


--
-- Name: nutrition_meal_nutrients nutrition_meal_nutrients_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nutrition_meal_nutrients
    ADD CONSTRAINT nutrition_meal_nutrients_pkey PRIMARY KEY (user_id, meal_id);


--
-- Name: nutrition_meals nutrition_meals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nutrition_meals
    ADD CONSTRAINT nutrition_meals_pkey PRIMARY KEY (user_id, meal_id);


--
-- Name: patient_clinical_problems patient_clinical_problems_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patient_clinical_problems
    ADD CONSTRAINT patient_clinical_problems_pkey PRIMARY KEY (id);


--
-- Name: patient_notes patient_notes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patient_notes
    ADD CONSTRAINT patient_notes_pkey PRIMARY KEY (id);


--
-- Name: patient_phase_history patient_phase_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patient_phase_history
    ADD CONSTRAINT patient_phase_history_pkey PRIMARY KEY (id);


--
-- Name: patient_phase_tracking patient_phase_tracking_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patient_phase_tracking
    ADD CONSTRAINT patient_phase_tracking_pkey PRIMARY KEY (id);


--
-- Name: patient_phase_tracking patient_phase_tracking_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patient_phase_tracking
    ADD CONSTRAINT patient_phase_tracking_user_id_key UNIQUE (user_id);


--
-- Name: payments payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (id);


--
-- Name: payments payments_razorpay_order_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_razorpay_order_id_key UNIQUE (razorpay_order_id);


--
-- Name: plans plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plans
    ADD CONSTRAINT plans_pkey PRIMARY KEY (id);


--
-- Name: protocol_records protocol_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.protocol_records
    ADD CONSTRAINT protocol_records_pkey PRIMARY KEY (id);


--
-- Name: questionnaire_questions questionnaire_questions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.questionnaire_questions
    ADD CONSTRAINT questionnaire_questions_pkey PRIMARY KEY (id);


--
-- Name: questionnaire_questions questionnaire_questions_question_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.questionnaire_questions
    ADD CONSTRAINT questionnaire_questions_question_id_key UNIQUE (question_id);


--
-- Name: questionnaire_responses questionnaire_responses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.questionnaire_responses
    ADD CONSTRAINT questionnaire_responses_pkey PRIMARY KEY (id);


--
-- Name: questionnaire_responses questionnaire_responses_user_id_question_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.questionnaire_responses
    ADD CONSTRAINT questionnaire_responses_user_id_question_id_key UNIQUE (user_id, question_id);


--
-- Name: questionnaire_sessions questionnaire_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.questionnaire_sessions
    ADD CONSTRAINT questionnaire_sessions_pkey PRIMARY KEY (session_id);


--
-- Name: questionnaire_topics questionnaire_topics_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.questionnaire_topics
    ADD CONSTRAINT questionnaire_topics_pkey PRIMARY KEY (id);


--
-- Name: questionnaire_topics questionnaire_topics_topic_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.questionnaire_topics
    ADD CONSTRAINT questionnaire_topics_topic_id_key UNIQUE (topic_id);


--
-- Name: resp_rate_points resp_rate_points_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.resp_rate_points
    ADD CONSTRAINT resp_rate_points_pkey PRIMARY KEY (user_id, start_ts, end_ts);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (version);


--
-- Name: sleep_segments sleep_segments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sleep_segments
    ADD CONSTRAINT sleep_segments_pkey PRIMARY KEY (user_id, start_ts, end_ts);


--
-- Name: spo2_points spo2_points_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.spo2_points
    ADD CONSTRAINT spo2_points_pkey PRIMARY KEY (user_id, start_ts, end_ts);


--
-- Name: staff staff_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff
    ADD CONSTRAINT staff_email_key UNIQUE (email);


--
-- Name: staff staff_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff
    ADD CONSTRAINT staff_pkey PRIMARY KEY (id);


--
-- Name: steps_points steps_points_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.steps_points
    ADD CONSTRAINT steps_points_pkey PRIMARY KEY (user_id, start_ts, end_ts);


--
-- Name: user_relationships unique_relationship; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_relationships
    ADD CONSTRAINT unique_relationship UNIQUE (tracker_user_id, tracked_user_id);


--
-- Name: daily_checks unique_user_date; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.daily_checks
    ADD CONSTRAINT unique_user_date UNIQUE (user_id, check_date);


--
-- Name: user_eligibility_summary user_eligibility_summary_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_eligibility_summary
    ADD CONSTRAINT user_eligibility_summary_pkey PRIMARY KEY (id);


--
-- Name: user_eligibility_summary user_eligibility_summary_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_eligibility_summary
    ADD CONSTRAINT user_eligibility_summary_user_id_key UNIQUE (user_id);


--
-- Name: user_exclusion_status user_exclusion_status_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_exclusion_status
    ADD CONSTRAINT user_exclusion_status_pkey PRIMARY KEY (id);


--
-- Name: user_plans user_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_plans
    ADD CONSTRAINT user_plans_pkey PRIMARY KEY (id);


--
-- Name: user_profiles user_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_profiles
    ADD CONSTRAINT user_profiles_pkey PRIMARY KEY (user_id);


--
-- Name: user_protocols user_protocols_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_protocols
    ADD CONSTRAINT user_protocols_pkey PRIMARY KEY (id);


--
-- Name: user_relationships user_relationships_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_relationships
    ADD CONSTRAINT user_relationships_pkey PRIMARY KEY (id);


--
-- Name: user_reports user_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_reports
    ADD CONSTRAINT user_reports_pkey PRIMARY KEY (id);


--
-- Name: user_stream_cursors user_stream_cursors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_stream_cursors
    ADD CONSTRAINT user_stream_cursors_pkey PRIMARY KEY (user_id, stream_type);


--
-- Name: users users_external_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_external_id_key UNIQUE (external_id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: audit_log_actor_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_log_actor_idx ON public.audit_log USING btree (actor);


--
-- Name: audit_log_occurred_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_log_occurred_at_idx ON public.audit_log USING btree (occurred_at DESC);


--
-- Name: audit_log_resource_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_log_resource_idx ON public.audit_log USING btree (resource_type, resource_id);


--
-- Name: clinical_alerts_active_dedupe_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX clinical_alerts_active_dedupe_idx ON public.clinical_alerts USING btree (user_id, alert_type, evidence_fingerprint) WHERE (status = ANY (ARRAY['active'::text, 'acknowledged'::text]));


--
-- Name: clinical_alerts_user_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX clinical_alerts_user_status_idx ON public.clinical_alerts USING btree (user_id, status, severity, triggered_at DESC);


--
-- Name: idx_api_sync_log_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_api_sync_log_created_at ON public.api_sync_log USING btree (created_at DESC);


--
-- Name: idx_api_sync_log_sync_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_api_sync_log_sync_type ON public.api_sync_log USING btree (sync_type);


--
-- Name: idx_api_sync_log_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_api_sync_log_user_id ON public.api_sync_log USING btree (user_id);


--
-- Name: idx_band_battery_user_serial; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_band_battery_user_serial ON public.fitness_band_batteries USING btree (user_id, band_serial);


--
-- Name: idx_band_battery_user_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_band_battery_user_time ON public.fitness_band_batteries USING btree (user_id, ts DESC);


--
-- Name: idx_blood_tests_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_blood_tests_user_id ON public.blood_tests USING btree (user_id);


--
-- Name: idx_body_metrics_measured_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_body_metrics_measured_date ON public.body_metrics USING btree (measured_date DESC);


--
-- Name: idx_body_metrics_user_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_body_metrics_user_date ON public.body_metrics USING btree (user_id, measured_date DESC);


--
-- Name: idx_body_metrics_user_date_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_body_metrics_user_date_unique ON public.body_metrics USING btree (user_id, measured_date);


--
-- Name: idx_body_metrics_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_body_metrics_user_id ON public.body_metrics USING btree (user_id);


--
-- Name: idx_body_metrics_vfa_risk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_body_metrics_vfa_risk ON public.body_metrics USING btree (vfa_risk_category);


--
-- Name: idx_body_metrics_vfa_value; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_body_metrics_vfa_value ON public.body_metrics USING btree (vfa_cm2);


--
-- Name: idx_cgm_sensor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cgm_sensor ON public.cgm_points USING btree (user_id, sensor_serial);


--
-- Name: idx_cgms_expires; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cgms_expires ON public.cgm_sensors USING btree (user_id, expires_at);


--
-- Name: idx_cgms_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cgms_status ON public.cgm_sensors USING btree (user_id, status);


--
-- Name: idx_distance_user_start; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_distance_user_start ON public.distance_points USING btree (user_id, start_ts);


--
-- Name: idx_energy_user_start; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_energy_user_start ON public.energy_points USING btree (user_id, start_ts);


--
-- Name: idx_exclusion_criteria_category_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_exclusion_criteria_category_id ON public.exclusion_criteria USING btree (category_id);


--
-- Name: idx_food_log_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_food_log_created ON public.food_log USING btree (created_at DESC);


--
-- Name: idx_food_log_meal; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_food_log_meal ON public.food_log USING btree (meal_id) WHERE (meal_id IS NOT NULL);


--
-- Name: idx_food_log_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_food_log_status ON public.food_log USING btree (user_id, upload_status);


--
-- Name: idx_food_log_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_food_log_user ON public.food_log USING btree (user_id);


--
-- Name: idx_hr_user_start; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hr_user_start ON public.heart_rate_points USING btree (user_id, start_ts);


--
-- Name: idx_hrv_user_start; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hrv_user_start ON public.hrv_sdnn_points USING btree (user_id, start_ts);


--
-- Name: idx_journey_milestones_milestone_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_journey_milestones_milestone_key ON public.journey_milestones USING btree (milestone_key);


--
-- Name: idx_journey_milestones_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_journey_milestones_status ON public.journey_milestones USING btree (status);


--
-- Name: idx_journey_milestones_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_journey_milestones_user_id ON public.journey_milestones USING btree (user_id);


--
-- Name: idx_journey_milestones_user_milestone_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_journey_milestones_user_milestone_unique ON public.journey_milestones USING btree (user_id, milestone_key);


--
-- Name: idx_journey_milestones_user_plan_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_journey_milestones_user_plan_id ON public.journey_milestones USING btree (user_plan_id);


--
-- Name: idx_kit_orders_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_kit_orders_user_id ON public.kit_orders USING btree (user_id);


--
-- Name: idx_lab_reports_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_lab_reports_user_id ON public.lab_reports USING btree (user_id);


--
-- Name: idx_meal_nutrients_food_items; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_meal_nutrients_food_items ON public.nutrition_meal_nutrients USING gin (food_items);


--
-- Name: idx_meals_user_tag; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_meals_user_tag ON public.nutrition_meals USING btree (user_id, tag) WHERE (tag IS NOT NULL);


--
-- Name: idx_meals_user_ts; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_meals_user_ts ON public.nutrition_meals USING btree (user_id, ts);


--
-- Name: idx_medication_history_action_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_medication_history_action_at ON public.medication_history USING btree (action_at DESC);


--
-- Name: idx_medication_history_record_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_medication_history_record_id ON public.medication_history USING btree (medication_record_id);


--
-- Name: idx_medication_history_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_medication_history_user_id ON public.medication_history USING btree (user_id);


--
-- Name: idx_medications_dates; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_medications_dates ON public.medications USING btree (start_date, end_date);


--
-- Name: idx_medications_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_medications_status ON public.medications USING btree (status);


--
-- Name: idx_medications_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_medications_user_id ON public.medications USING btree (user_id);


--
-- Name: idx_patient_notes_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_patient_notes_created_at ON public.patient_notes USING btree (created_at DESC);


--
-- Name: idx_patient_notes_is_deleted; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_patient_notes_is_deleted ON public.patient_notes USING btree (is_deleted);


--
-- Name: idx_patient_notes_note_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_patient_notes_note_type ON public.patient_notes USING btree (note_type);


--
-- Name: idx_patient_notes_priority; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_patient_notes_priority ON public.patient_notes USING btree (priority);


--
-- Name: idx_patient_notes_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_patient_notes_user_id ON public.patient_notes USING btree (user_id);


--
-- Name: idx_payments_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payments_user_id ON public.payments USING btree (user_id);


--
-- Name: idx_pph_changed_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pph_changed_at ON public.patient_phase_history USING btree (changed_at DESC);


--
-- Name: idx_pph_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pph_user_id ON public.patient_phase_history USING btree (user_id);


--
-- Name: idx_ppt_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ppt_status ON public.patient_phase_tracking USING btree (phase_status);


--
-- Name: idx_questionnaire_responses_question_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_questionnaire_responses_question_id ON public.questionnaire_responses USING btree (question_id);


--
-- Name: idx_questionnaire_responses_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_questionnaire_responses_user_id ON public.questionnaire_responses USING btree (user_id);


--
-- Name: idx_resp_user_start; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_resp_user_start ON public.resp_rate_points USING btree (user_id, start_ts);


--
-- Name: idx_sleep_user_start; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sleep_user_start ON public.sleep_segments USING btree (user_id, start_ts);


--
-- Name: idx_spo2_user_start; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_spo2_user_start ON public.spo2_points USING btree (user_id, start_ts);


--
-- Name: idx_steps_user_start; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_steps_user_start ON public.steps_points USING btree (user_id, start_ts);


--
-- Name: idx_temp_user_start; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_temp_user_start ON public.body_temperature_points USING btree (user_id, start_ts);


--
-- Name: idx_user_eligibility_summary_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_eligibility_summary_status ON public.user_eligibility_summary USING btree (eligibility_status);


--
-- Name: idx_user_exclusion_status_criteria_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_exclusion_status_criteria_id ON public.user_exclusion_status USING btree (exclusion_criteria_id);


--
-- Name: idx_user_exclusion_status_is_eligible; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_exclusion_status_is_eligible ON public.user_exclusion_status USING btree (user_id, is_eligible);


--
-- Name: idx_user_exclusion_status_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_exclusion_status_user_id ON public.user_exclusion_status USING btree (user_id);


--
-- Name: idx_user_exclusion_status_user_plan_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_exclusion_status_user_plan_id ON public.user_exclusion_status USING btree (user_plan_id);


--
-- Name: idx_user_exclusion_status_user_plan_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_exclusion_status_user_plan_unique ON public.user_exclusion_status USING btree (user_id, user_plan_id, exclusion_criteria_id);


--
-- Name: idx_user_plans_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_plans_status ON public.user_plans USING btree (status);


--
-- Name: idx_user_plans_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_plans_user_id ON public.user_plans USING btree (user_id);


--
-- Name: idx_user_profiles_call_token; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_profiles_call_token ON public.user_profiles USING btree (call_token) WHERE (call_token IS NOT NULL);


--
-- Name: idx_user_profiles_device_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_profiles_device_type ON public.user_profiles USING btree (device_type) WHERE (device_type IS NOT NULL);


--
-- Name: idx_user_profiles_email; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_user_profiles_email ON public.user_profiles USING btree (email) WHERE (email IS NOT NULL);


--
-- Name: idx_user_profiles_phone; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_user_profiles_phone ON public.user_profiles USING btree (phone) WHERE (phone IS NOT NULL);


--
-- Name: idx_user_profiles_plan_expiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_profiles_plan_expiry ON public.user_profiles USING btree (plan_expiry_date DESC NULLS LAST);


--
-- Name: idx_user_protocols_updated_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_protocols_updated_at ON public.user_protocols USING btree (updated_at DESC);


--
-- Name: idx_user_protocols_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_protocols_user_id ON public.user_protocols USING btree (user_id);


--
-- Name: idx_user_relationships_tracked; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_relationships_tracked ON public.user_relationships USING btree (tracked_user_id);


--
-- Name: idx_user_relationships_tracker; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_relationships_tracker ON public.user_relationships USING btree (tracker_user_id);


--
-- Name: idx_user_relationships_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_relationships_type ON public.user_relationships USING btree (relationship_type);


--
-- Name: idx_user_reports_user_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_reports_user_date ON public.user_reports USING btree (user_id, report_date DESC);


--
-- Name: idx_user_reports_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_reports_user_id ON public.user_reports USING btree (user_id);


--
-- Name: patient_clinical_problems_active_dedupe_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX patient_clinical_problems_active_dedupe_idx ON public.patient_clinical_problems USING btree (user_id, problem_key, source) WHERE ((status = ANY (ARRAY['suspected'::text, 'active'::text])) AND (review_status <> 'dismissed'::text));


--
-- Name: patient_clinical_problems_user_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX patient_clinical_problems_user_status_idx ON public.patient_clinical_problems USING btree (user_id, status, review_status);


--
-- Name: protocol_records_generated_at_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX protocol_records_generated_at_idx ON public.protocol_records USING btree (generated_at DESC);


--
-- Name: protocol_records_patient_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX protocol_records_patient_id_idx ON public.protocol_records USING btree (patient_id);


--
-- Name: protocol_records_patient_name_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX protocol_records_patient_name_idx ON public.protocol_records USING btree (patient_name);


--
-- Name: users_assigned_dha_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX users_assigned_dha_idx ON public.users USING btree (assigned_dha_id);


--
-- Name: users_assigned_doctor_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX users_assigned_doctor_idx ON public.users USING btree (assigned_doctor_id);


--
-- Name: users_pending_erasure_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX users_pending_erasure_idx ON public.users USING btree (pending_erasure_at) WHERE (pending_erasure_at IS NOT NULL);


--
-- Name: nutrition_meals after_insert_nutrition_meals; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER after_insert_nutrition_meals AFTER INSERT ON public.nutrition_meals FOR EACH ROW EXECUTE FUNCTION public.notify_new_meal();


--
-- Name: medications medication_change_trigger; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER medication_change_trigger AFTER INSERT OR UPDATE ON public.medications FOR EACH ROW EXECUTE FUNCTION public.log_medication_change();


--
-- Name: user_plans trigger_create_milestones; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trigger_create_milestones AFTER INSERT ON public.user_plans FOR EACH ROW EXECUTE FUNCTION public.create_default_milestones_for_user();


--
-- Name: nutrition_meals validate_meal_user_trigger; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER validate_meal_user_trigger BEFORE INSERT OR UPDATE ON public.nutrition_meals FOR EACH ROW EXECUTE FUNCTION public.validate_meal_user_id();


--
-- Name: api_sync_log api_sync_log_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_sync_log
    ADD CONSTRAINT api_sync_log_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: blood_tests blood_tests_user_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blood_tests
    ADD CONSTRAINT blood_tests_user_plan_id_fkey FOREIGN KEY (user_plan_id) REFERENCES public.user_plans(id);


--
-- Name: body_metrics body_metrics_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.body_metrics
    ADD CONSTRAINT body_metrics_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: body_temperature_points body_temperature_points_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.body_temperature_points
    ADD CONSTRAINT body_temperature_points_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: bp_points bp_points_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bp_points
    ADD CONSTRAINT bp_points_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: cgm_points cgm_points_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cgm_points
    ADD CONSTRAINT cgm_points_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: cgm_sensors cgm_sensors_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cgm_sensors
    ADD CONSTRAINT cgm_sensors_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: clinical_alerts clinical_alerts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.clinical_alerts
    ADD CONSTRAINT clinical_alerts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: daily_checks daily_checks_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.daily_checks
    ADD CONSTRAINT daily_checks_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: daily_metrics daily_metrics_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.daily_metrics
    ADD CONSTRAINT daily_metrics_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: distance_points distance_points_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.distance_points
    ADD CONSTRAINT distance_points_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: energy_points energy_points_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.energy_points
    ADD CONSTRAINT energy_points_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: exclusion_criteria exclusion_criteria_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exclusion_criteria
    ADD CONSTRAINT exclusion_criteria_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.exclusion_criteria_categories(id) ON DELETE CASCADE;


--
-- Name: fitness_band_batteries fitness_band_batteries_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fitness_band_batteries
    ADD CONSTRAINT fitness_band_batteries_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: fitness_bands fitness_bands_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fitness_bands
    ADD CONSTRAINT fitness_bands_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: blood_tests fk_blood_tests_user; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.blood_tests
    ADD CONSTRAINT fk_blood_tests_user FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: kit_orders fk_kit_orders_user; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kit_orders
    ADD CONSTRAINT fk_kit_orders_user FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: lab_reports fk_lab_reports_user; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lab_reports
    ADD CONSTRAINT fk_lab_reports_user FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: payments fk_payments_user; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT fk_payments_user FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_relationships fk_tracked_user; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_relationships
    ADD CONSTRAINT fk_tracked_user FOREIGN KEY (tracked_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_relationships fk_tracker_user; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_relationships
    ADD CONSTRAINT fk_tracker_user FOREIGN KEY (tracker_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_plans fk_user_plans_user; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_plans
    ADD CONSTRAINT fk_user_plans_user FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: food_log food_log_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.food_log
    ADD CONSTRAINT food_log_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: heart_rate_points heart_rate_points_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.heart_rate_points
    ADD CONSTRAINT heart_rate_points_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: hrv_sdnn_points hrv_sdnn_points_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hrv_sdnn_points
    ADD CONSTRAINT hrv_sdnn_points_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: journey_milestones journey_milestones_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.journey_milestones
    ADD CONSTRAINT journey_milestones_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: journey_milestones journey_milestones_user_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.journey_milestones
    ADD CONSTRAINT journey_milestones_user_plan_id_fkey FOREIGN KEY (user_plan_id) REFERENCES public.user_plans(id) ON DELETE CASCADE;


--
-- Name: kit_orders kit_orders_user_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kit_orders
    ADD CONSTRAINT kit_orders_user_plan_id_fkey FOREIGN KEY (user_plan_id) REFERENCES public.user_plans(id);


--
-- Name: lab_reports lab_reports_blood_test_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lab_reports
    ADD CONSTRAINT lab_reports_blood_test_id_fkey FOREIGN KEY (blood_test_id) REFERENCES public.blood_tests(id);


--
-- Name: lifestyle_info lifestyle_info_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lifestyle_info
    ADD CONSTRAINT lifestyle_info_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: medication_history medication_history_medication_record_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.medication_history
    ADD CONSTRAINT medication_history_medication_record_id_fkey FOREIGN KEY (medication_record_id) REFERENCES public.medications(id) ON DELETE CASCADE;


--
-- Name: medication_history medication_history_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.medication_history
    ADD CONSTRAINT medication_history_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: medications medications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.medications
    ADD CONSTRAINT medications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: nutrition_meal_nutrients nutrition_meal_nutrients_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nutrition_meal_nutrients
    ADD CONSTRAINT nutrition_meal_nutrients_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: nutrition_meals nutrition_meals_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nutrition_meals
    ADD CONSTRAINT nutrition_meals_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: patient_clinical_problems patient_clinical_problems_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patient_clinical_problems
    ADD CONSTRAINT patient_clinical_problems_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: patient_notes patient_notes_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patient_notes
    ADD CONSTRAINT patient_notes_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: patient_phase_history patient_phase_history_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patient_phase_history
    ADD CONSTRAINT patient_phase_history_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: patient_phase_tracking patient_phase_tracking_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patient_phase_tracking
    ADD CONSTRAINT patient_phase_tracking_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: payments payments_user_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_user_plan_id_fkey FOREIGN KEY (user_plan_id) REFERENCES public.user_plans(id);


--
-- Name: questionnaire_questions questionnaire_questions_topic_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.questionnaire_questions
    ADD CONSTRAINT questionnaire_questions_topic_id_fkey FOREIGN KEY (topic_id) REFERENCES public.questionnaire_topics(topic_id) ON DELETE CASCADE;


--
-- Name: questionnaire_responses questionnaire_responses_question_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.questionnaire_responses
    ADD CONSTRAINT questionnaire_responses_question_id_fkey FOREIGN KEY (question_id) REFERENCES public.questionnaire_questions(question_id) ON DELETE CASCADE;


--
-- Name: questionnaire_responses questionnaire_responses_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.questionnaire_responses
    ADD CONSTRAINT questionnaire_responses_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.questionnaire_sessions(session_id) ON DELETE SET NULL;


--
-- Name: questionnaire_responses questionnaire_responses_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.questionnaire_responses
    ADD CONSTRAINT questionnaire_responses_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: questionnaire_sessions questionnaire_sessions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.questionnaire_sessions
    ADD CONSTRAINT questionnaire_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: resp_rate_points resp_rate_points_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.resp_rate_points
    ADD CONSTRAINT resp_rate_points_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: sleep_segments sleep_segments_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sleep_segments
    ADD CONSTRAINT sleep_segments_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: spo2_points spo2_points_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.spo2_points
    ADD CONSTRAINT spo2_points_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: steps_points steps_points_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.steps_points
    ADD CONSTRAINT steps_points_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_eligibility_summary user_eligibility_summary_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_eligibility_summary
    ADD CONSTRAINT user_eligibility_summary_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_eligibility_summary user_eligibility_summary_user_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_eligibility_summary
    ADD CONSTRAINT user_eligibility_summary_user_plan_id_fkey FOREIGN KEY (user_plan_id) REFERENCES public.user_plans(id) ON DELETE SET NULL;


--
-- Name: user_exclusion_status user_exclusion_status_exclusion_criteria_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_exclusion_status
    ADD CONSTRAINT user_exclusion_status_exclusion_criteria_id_fkey FOREIGN KEY (exclusion_criteria_id) REFERENCES public.exclusion_criteria(id) ON DELETE CASCADE;


--
-- Name: user_exclusion_status user_exclusion_status_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_exclusion_status
    ADD CONSTRAINT user_exclusion_status_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_exclusion_status user_exclusion_status_user_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_exclusion_status
    ADD CONSTRAINT user_exclusion_status_user_plan_id_fkey FOREIGN KEY (user_plan_id) REFERENCES public.user_plans(id) ON DELETE CASCADE;


--
-- Name: user_plans user_plans_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_plans
    ADD CONSTRAINT user_plans_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.plans(id);


--
-- Name: user_profiles user_profiles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_profiles
    ADD CONSTRAINT user_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_protocols user_protocols_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_protocols
    ADD CONSTRAINT user_protocols_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_reports user_reports_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_reports
    ADD CONSTRAINT user_reports_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_stream_cursors user_stream_cursors_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_stream_cursors
    ADD CONSTRAINT user_stream_cursors_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: users users_assigned_dha_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_assigned_dha_id_fkey FOREIGN KEY (assigned_dha_id) REFERENCES public.staff(id) ON DELETE SET NULL;


--
-- Name: users users_assigned_doctor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_assigned_doctor_id_fkey FOREIGN KEY (assigned_doctor_id) REFERENCES public.staff(id) ON DELETE SET NULL;


--
-- PostgreSQL database dump complete
--

\unrestrict jhXJ92q3gmSDF11a15kToqh4FvS5RO6Y6caKUEiJn9fff7aDEiAbfVHQbHrvF9x

