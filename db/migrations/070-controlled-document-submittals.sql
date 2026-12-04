ALTER TABLE project_correspondence
 ADD COLUMN document_revision integer CHECK(document_revision>0);

UPDATE project_correspondence c
SET document_revision=d.version
FROM project_documents d
WHERE c.document_id=d.id AND c.document_revision IS NULL;

ALTER TABLE project_correspondence
 ADD CONSTRAINT submittal_requires_document_revision CHECK(
   kind<>'Submittal' OR (document_id IS NOT NULL AND document_revision IS NOT NULL)
 ) NOT VALID;
