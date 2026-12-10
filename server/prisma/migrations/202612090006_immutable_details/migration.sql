BEGIN;
CREATE FUNCTION protect_engineering_detail() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE ids TEXT[] := ARRAY[]::TEXT[]; blocked BOOLEAN;
    BEGIN
      IF TG_OP <> 'INSERT' THEN ids := array_append(ids,to_jsonb(OLD)->>TG_ARGV[1]); END IF;
      IF TG_OP <> 'DELETE' THEN ids := array_append(ids,to_jsonb(NEW)->>TG_ARGV[1]); END IF;
      EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE id=ANY($1) AND status IN (''APROVADO'',''EMITIDO''))',TG_ARGV[0]) INTO blocked USING ids;
      IF blocked THEN RAISE EXCEPTION 'approved_record_immutable'; END IF;
      IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
      RETURN NEW;
    END;
  $$;
CREATE TRIGGER immutable_calc_memory_diameter_rows BEFORE INSERT OR UPDATE OR DELETE ON calc_memory_diameter_rows
      FOR EACH ROW EXECUTE FUNCTION protect_engineering_detail('calc_memories','calc_memory_id');
CREATE TRIGGER immutable_piping_spec_wall_tables BEFORE INSERT OR UPDATE OR DELETE ON piping_spec_wall_tables
      FOR EACH ROW EXECUTE FUNCTION protect_engineering_detail('piping_specs','spec_id');
CREATE TRIGGER immutable_piping_spec_items BEFORE INSERT OR UPDATE OR DELETE ON piping_spec_items
      FOR EACH ROW EXECUTE FUNCTION protect_engineering_detail('piping_specs','document_id');
CREATE TRIGGER immutable_bom_items BEFORE INSERT OR UPDATE OR DELETE ON bom_items
      FOR EACH ROW EXECUTE FUNCTION protect_engineering_detail('bom_headers','document_id');
CREATE TRIGGER immutable_material_requisition_items BEFORE INSERT OR UPDATE OR DELETE ON material_requisition_items
      FOR EACH ROW EXECUTE FUNCTION protect_engineering_detail('material_requisitions','document_id');
CREATE TRIGGER immutable_purchase_order_items BEFORE INSERT OR UPDATE OR DELETE ON purchase_order_items
      FOR EACH ROW EXECUTE FUNCTION protect_engineering_detail('purchase_orders','document_id');
COMMIT;
