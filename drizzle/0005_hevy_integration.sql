CREATE TABLE "hevy_body_measurements" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"connection_id" text NOT NULL,
	"external_id" text NOT NULL,
	"date" text NOT NULL,
	"measurements" jsonb NOT NULL,
	"source_updated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hevy_connections" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"auth_type" text NOT NULL,
	"encrypted_credentials" text NOT NULL,
	"hevy_user_id" text,
	"hevy_username" text,
	"status" text DEFAULT 'connected' NOT NULL,
	"sync_phase" text DEFAULT 'workouts' NOT NULL,
	"sync_page" integer DEFAULT 1 NOT NULL,
	"sync_mode" text,
	"sync_started_at" timestamp with time zone,
	"sync_cursor_at" timestamp with time zone,
	"sync_requested_at" timestamp with time zone,
	"retry_after_at" timestamp with time zone,
	"last_sync_at" timestamp with time zone,
	"last_sync_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hevy_resources" (
	"id" text PRIMARY KEY NOT NULL,
	"connection_id" text NOT NULL,
	"resource_type" text NOT NULL,
	"external_id" text NOT NULL,
	"local_record_id" text,
	"source_updated_at" timestamp with time zone,
	"payload" jsonb NOT NULL,
	"deleted_at" timestamp with time zone,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "exercises" ADD COLUMN "source_integration_id" text;--> statement-breakpoint
ALTER TABLE "exercises" ADD COLUMN "source_external_id" text;--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "source_integration_id" text;--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "source_external_id" text;--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN "source_integration_id" text;--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN "source_external_id" text;--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN "source_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "hevy_body_measurements" ADD CONSTRAINT "hevy_body_measurements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hevy_body_measurements" ADD CONSTRAINT "hevy_body_measurements_connection_id_hevy_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."hevy_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hevy_connections" ADD CONSTRAINT "hevy_connections_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hevy_resources" ADD CONSTRAINT "hevy_resources_connection_id_hevy_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."hevy_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "hevy_body_measurements_external_unique" ON "hevy_body_measurements" USING btree ("connection_id","external_id");--> statement-breakpoint
CREATE INDEX "hevy_body_measurements_user_date_idx" ON "hevy_body_measurements" USING btree ("user_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "hevy_connections_user_unique" ON "hevy_connections" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hevy_connections_hevy_user_unique" ON "hevy_connections" USING btree ("hevy_user_id");--> statement-breakpoint
CREATE INDEX "hevy_connections_sync_idx" ON "hevy_connections" USING btree ("status","sync_requested_at");--> statement-breakpoint
CREATE UNIQUE INDEX "hevy_resources_external_unique" ON "hevy_resources" USING btree ("connection_id","resource_type","external_id");--> statement-breakpoint
CREATE INDEX "hevy_resources_connection_type_idx" ON "hevy_resources" USING btree ("connection_id","resource_type");--> statement-breakpoint
ALTER TABLE "exercises" ADD CONSTRAINT "exercises_source_integration_id_hevy_connections_id_fk" FOREIGN KEY ("source_integration_id") REFERENCES "public"."hevy_connections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routines" ADD CONSTRAINT "routines_source_integration_id_hevy_connections_id_fk" FOREIGN KEY ("source_integration_id") REFERENCES "public"."hevy_connections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workouts" ADD CONSTRAINT "workouts_source_integration_id_hevy_connections_id_fk" FOREIGN KEY ("source_integration_id") REFERENCES "public"."hevy_connections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "exercises_integration_external_unique" ON "exercises" USING btree ("source_integration_id","source_external_id") WHERE "exercises"."source_integration_id" is not null and "exercises"."source_external_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "routines_integration_external_unique" ON "routines" USING btree ("source_integration_id","source_external_id") WHERE "routines"."source_integration_id" is not null and "routines"."source_external_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "workouts_integration_external_unique" ON "workouts" USING btree ("source_integration_id","source_external_id") WHERE "workouts"."source_integration_id" is not null and "workouts"."source_external_id" is not null;