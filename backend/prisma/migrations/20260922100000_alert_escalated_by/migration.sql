-- Auteur de l'escalade d'une alerte. Sans cette trace, impossible d'empêcher
-- qu'un superviseur clôture l'investigation qu'il a lui-même déclenchée :
-- `qualifiedBy` porte le premier qualifiant, pas l'escaladeur.
ALTER TABLE "Alert" ADD COLUMN "escalatedBy" TEXT;
