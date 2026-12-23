-- =============================================================================
-- Migration: system_costs.mantenimiento_propsearch
-- File:      20261223130000_system_costs_mantenimiento_propsearch.sql
-- Purpose:   Costo fijo mensual "Mantenimiento PropSearch" en la sección
--            "Pagado al desarrollador" de /gastos. "mantenimiento_crm" pasa a
--            ser solo el mantenimiento del CRM.
-- =============================================================================

ALTER TABLE public.system_costs
  ADD COLUMN IF NOT EXISTS mantenimiento_propsearch numeric NOT NULL DEFAULT 0;
