ALTER TABLE resort_settings ADD COLUMN booking_change_fee decimal(12,2) NOT NULL DEFAULT 0,
 ADD COLUMN booking_cancellation_fee decimal(12,2) NOT NULL DEFAULT 0,
 ADD CONSTRAINT resort_booking_fees_nonnegative CHECK (booking_change_fee >= 0 AND booking_cancellation_fee >= 0);
ALTER TABLE booking_change_previews ADD COLUMN fee_quote jsonb;
ALTER TABLE booking_changes ADD COLUMN fee_quote jsonb;
ALTER TABLE booking_settlements ADD COLUMN configured_fee decimal(12,2),
 ADD COLUMN applied_fee decimal(12,2), ADD COLUMN waived_fee decimal(12,2),
 ADD COLUMN waiver_reason varchar(1000),
 ADD CONSTRAINT booking_fee_amounts CHECK (configured_fee >= 0 AND applied_fee >= 0 AND waived_fee >= 0);
ALTER TABLE reservations ADD COLUMN completed_booking_sales decimal(12,2),
 ADD COLUMN completed_rental_sales decimal(12,2),
 ADD CONSTRAINT completed_sales_values CHECK (
 (completed_booking_sales IS NULL AND completed_rental_sales IS NULL) OR
 (status = 'CHECKED_OUT' AND checked_out_at IS NOT NULL AND completed_booking_sales >= 0 AND completed_rental_sales >= 0
 AND completed_booking_sales IS NOT NULL AND completed_rental_sales IS NOT NULL));
CREATE FUNCTION preserve_completed_sales() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.completed_booking_sales IS NOT NULL AND
 (NEW.completed_booking_sales IS DISTINCT FROM OLD.completed_booking_sales OR
 NEW.completed_rental_sales IS DISTINCT FROM OLD.completed_rental_sales OR
 NEW.checked_out_at IS DISTINCT FROM OLD.checked_out_at OR NEW.status IS DISTINCT FROM OLD.status)
 THEN RAISE EXCEPTION 'Completed sales are immutable'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER completed_sales_immutable BEFORE UPDATE ON reservations FOR EACH ROW EXECUTE FUNCTION preserve_completed_sales();
INSERT INTO permissions(id,key,description,created_at) VALUES
 (gen_random_uuid(),'revenue:read','View cash movement and completed sales reports',now()),
 (gen_random_uuid(),'booking-fees:waive','Waive guest booking fees with a reason',now()) ON CONFLICT(key) DO NOTHING;
INSERT INTO roles(id,key,name,description,is_system,created_at,updated_at)
 VALUES(gen_random_uuid(),'FINANCE','Finance','Revenue reporting only',true,now(),now()) ON CONFLICT(key) DO NOTHING;
INSERT INTO role_permissions(role_id,permission_id)
 SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
 WHERE (r.key IN ('ADMIN','SUPERADMIN') AND p.key IN ('revenue:read','booking-fees:waive'))
 OR (r.key='FINANCE' AND p.key='revenue:read') ON CONFLICT DO NOTHING;
CREATE FUNCTION preserve_accepted_fee_quote() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.fee_quote IS NOT NULL AND
 (NEW.fee_quote IS DISTINCT FROM OLD.fee_quote OR NEW.proposal IS DISTINCT FROM OLD.proposal OR
 NEW.booking_version IS DISTINCT FROM OLD.booking_version OR NEW.source IS DISTINCT FROM OLD.source OR
 NEW.kind IS DISTINCT FROM OLD.kind)
 THEN RAISE EXCEPTION 'Accepted fee quotes are immutable'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER accepted_fee_quote_immutable BEFORE UPDATE ON booking_changes FOR EACH ROW EXECUTE FUNCTION preserve_accepted_fee_quote();
