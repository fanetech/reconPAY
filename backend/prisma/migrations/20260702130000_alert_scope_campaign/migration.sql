-- Alertes de niveau campagne (moteur de règles/seuils).
ALTER TYPE "AlertScope" ADD VALUE IF NOT EXISTS 'CAMPAIGN' BEFORE 'CHANNEL';
