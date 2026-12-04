CREATE TABLE material_transfers (
 id uuid PRIMARY KEY, source_project_id uuid NOT NULL REFERENCES projects(id), destination_project_id uuid NOT NULL REFERENCES projects(id),
 material_id uuid NOT NULL REFERENCES materials(id), material_name text NOT NULL, unit text NOT NULL, specification text NOT NULL DEFAULT '',
 quantity numeric(18,6) NOT NULL CHECK(quantity>0), received numeric(18,6) NOT NULL DEFAULT 0 CHECK(received>=0 AND received<=quantity),
 reference text NOT NULL, request_hash text NOT NULL, dispatch_date date NOT NULL, note text NOT NULL,
 created_by uuid REFERENCES users(id), created_by_name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), version integer NOT NULL DEFAULT 1,
 CHECK(source_project_id<>destination_project_id)
);
CREATE UNIQUE INDEX material_transfer_reference ON material_transfers(source_project_id,lower(reference));
CREATE TABLE material_transfer_events (
 id uuid PRIMARY KEY, transfer_id uuid NOT NULL REFERENCES material_transfers(id), project_id uuid NOT NULL REFERENCES projects(id),
 action text NOT NULL CHECK(action IN ('Dispatched','Received','Note')), quantity numeric(18,6) NOT NULL DEFAULT 0 CHECK(quantity>=0),
 material_id uuid REFERENCES materials(id), event_date date NOT NULL, note text NOT NULL, request_hash text NOT NULL, request_id uuid NOT NULL UNIQUE,
 actor_id uuid REFERENCES users(id), actor_name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX material_transfer_destination ON material_transfers(destination_project_id);
