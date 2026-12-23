-- =============================================================================
-- Migration: system_costs.ycloud
-- File:      20261223120000_system_costs_ycloud.sql
-- Purpose:   Costo fijo mensual "YCloud" en la sección "Debitado de la tarjeta"
--            de la card "CRM · Costos fijos" de /gastos.
-- =============================================================================

ALTER TABLE public.system_costs
  ADD COLUMN IF NOT EXISTS ycloud numeric NOT NULL DEFAULT 0;
