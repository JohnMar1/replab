ALTER TABLE "hevy_body_measurements" DROP CONSTRAINT "hevy_body_measurements_connection_id_hevy_connections_id_fk";
--> statement-breakpoint
ALTER TABLE "hevy_body_measurements" ALTER COLUMN "connection_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "hevy_body_measurements" ADD CONSTRAINT "hevy_body_measurements_connection_id_hevy_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."hevy_connections"("id") ON DELETE set null ON UPDATE no action;