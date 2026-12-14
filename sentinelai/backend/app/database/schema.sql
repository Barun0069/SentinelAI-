-- SentinelAI PostgreSQL Database Creation Script (18 Tables)
-- Run in psql or pgAdmin:
--   CREATE DATABASE sentinelai_db;
--   \c sentinelai_db;

CREATE TYPE user_role_enum AS ENUM ('ADMIN', 'ENGINEER', 'MAINTENANCE_TECHNICIAN');
CREATE TYPE machine_status_enum AS ENUM ('HEALTHY', 'WARNING', 'CRITICAL', 'MAINTENANCE');
CREATE TYPE task_status_enum AS ENUM ('PENDING', 'APPROVED', 'IN_PROGRESS', 'COMPLETED', 'REJECTED');

CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) UNIQUE NOT NULL,
    full_name VARCHAR(150) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role user_role_enum NOT NULL DEFAULT 'ENGINEER',
    department VARCHAR(100),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE machines (
    id SERIAL PRIMARY KEY,
    machine_code VARCHAR(64) UNIQUE NOT NULL,
    name VARCHAR(150) NOT NULL,
    category VARCHAR(100) NOT NULL,
    manufacturer VARCHAR(120) NOT NULL,
    installation_date TIMESTAMPTZ NOT NULL,
    operating_hours DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    status machine_status_enum NOT NULL DEFAULT 'HEALTHY',
    location VARCHAR(150) NOT NULL,
    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE sensors (
    id SERIAL PRIMARY KEY,
    machine_id INTEGER NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
    parameter_name VARCHAR(64) NOT NULL,
    unit VARCHAR(32) NOT NULL,
    min_threshold DOUBLE PRECISION NOT NULL,
    max_threshold DOUBLE PRECISION NOT NULL,
    warning_threshold DOUBLE PRECISION NOT NULL,
    critical_threshold DOUBLE PRECISION NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_machine_sensor_param UNIQUE (machine_id, parameter_name)
);

CREATE TABLE sensor_readings (
    id SERIAL PRIMARY KEY,
    machine_id INTEGER NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
    temperature DOUBLE PRECISION NOT NULL,
    vibration DOUBLE PRECISION NOT NULL,
    pressure DOUBLE PRECISION NOT NULL,
    rpm DOUBLE PRECISION NOT NULL,
    operating_hours DOUBLE PRECISION NOT NULL,
    data_source VARCHAR(32) NOT NULL DEFAULT 'SIMULATED',
    is_abnormal BOOLEAN NOT NULL DEFAULT FALSE,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX ix_sensor_readings_machine_time ON sensor_readings (machine_id, recorded_at);

CREATE TABLE datasets (
    id SERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    dataset_type VARCHAR(64) NOT NULL,
    file_path VARCHAR(500) NOT NULL,
    row_count INTEGER NOT NULL,
    column_count INTEGER NOT NULL,
    missing_values_count INTEGER NOT NULL DEFAULT 0,
    duplicate_rows_count INTEGER NOT NULL DEFAULT 0,
    schema_summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    uploaded_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE model_versions (
    id SERIAL PRIMARY KEY,
    model_name VARCHAR(100) NOT NULL,
    algorithm VARCHAR(64) NOT NULL,
    task_type VARCHAR(64) NOT NULL,
    version_tag VARCHAR(64) NOT NULL,
    artifact_path VARCHAR(500) NOT NULL,
    metrics_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    dataset_id INTEGER REFERENCES datasets(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    trained_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_model_name_version UNIQUE (model_name, version_tag)
);

CREATE TABLE predictions (
    id SERIAL PRIMARY KEY,
    machine_id INTEGER NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
    model_version_id INTEGER REFERENCES model_versions(id) ON DELETE SET NULL,
    model_name VARCHAR(100) NOT NULL,
    failure_probability DOUBLE PRECISION NOT NULL,
    predicted_class INTEGER NOT NULL,
    failure_category VARCHAR(100),
    confidence_score DOUBLE PRECISION NOT NULL,
    input_features_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    data_source VARCHAR(32) NOT NULL DEFAULT 'SIMULATED',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE anomaly_events (
    id SERIAL PRIMARY KEY,
    machine_id INTEGER NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
    anomaly_score DOUBLE PRECISION NOT NULL,
    is_anomaly BOOLEAN NOT NULL,
    severity VARCHAR(32) NOT NULL,
    abnormal_features_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    details TEXT NOT NULL,
    detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE explanations (
    id SERIAL PRIMARY KEY,
    prediction_id INTEGER UNIQUE NOT NULL REFERENCES predictions(id) ON DELETE CASCADE,
    shap_values_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    top_contributors_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    base_value DOUBLE PRECISION NOT NULL,
    summary_text TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE maintenance_tasks (
    id SERIAL PRIMARY KEY,
    machine_id INTEGER NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
    assigned_to_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    approved_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    title VARCHAR(200) NOT NULL,
    description TEXT NOT NULL,
    priority VARCHAR(32) NOT NULL DEFAULT 'MEDIUM',
    status task_status_enum NOT NULL DEFAULT 'PENDING',
    recommended_by_agent BOOLEAN NOT NULL DEFAULT FALSE,
    due_date TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE maintenance_history (
    id SERIAL PRIMARY KEY,
    task_id INTEGER NOT NULL REFERENCES maintenance_tasks(id) ON DELETE CASCADE,
    machine_id INTEGER NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
    performed_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action_taken TEXT NOT NULL,
    parts_replaced VARCHAR(255),
    outcome_notes TEXT,
    completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE agent_logs (
    id SERIAL PRIMARY KEY,
    workflow_run_id VARCHAR(64) NOT NULL,
    machine_id INTEGER REFERENCES machines(id) ON DELETE SET NULL,
    agent_name VARCHAR(100) NOT NULL,
    step_order INTEGER NOT NULL,
    status VARCHAR(32) NOT NULL,
    duration_ms INTEGER NOT NULL,
    input_summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    output_summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    error_message TEXT,
    executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE simulation_sessions (
    id SERIAL PRIMARY KEY,
    machine_id INTEGER NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
    created_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    scenario_name VARCHAR(150) NOT NULL,
    speed_multiplier DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    baseline_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMPTZ
);

CREATE TABLE simulation_readings (
    id SERIAL PRIMARY KEY,
    session_id INTEGER NOT NULL REFERENCES simulation_sessions(id) ON DELETE CASCADE,
    temperature DOUBLE PRECISION NOT NULL,
    vibration DOUBLE PRECISION NOT NULL,
    pressure DOUBLE PRECISION NOT NULL,
    rpm DOUBLE PRECISION NOT NULL,
    predicted_failure_prob DOUBLE PRECISION NOT NULL,
    anomaly_score DOUBLE PRECISION NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE reports (
    id SERIAL PRIMARY KEY,
    machine_id INTEGER REFERENCES machines(id) ON DELETE SET NULL,
    generated_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    title VARCHAR(200) NOT NULL,
    report_type VARCHAR(64) NOT NULL DEFAULT 'EQUIPMENT_HEALTH',
    file_path VARCHAR(500) NOT NULL,
    summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE ai_conversations (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL DEFAULT 'SentinelAI Diagnostic Session',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE ai_messages (
    id SERIAL PRIMARY KEY,
    conversation_id INTEGER NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
    role VARCHAR(32) NOT NULL,
    content TEXT NOT NULL,
    model_used VARCHAR(100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_logs (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action VARCHAR(100) NOT NULL,
    resource_type VARCHAR(64) NOT NULL,
    resource_id VARCHAR(64),
    details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
