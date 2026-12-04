ALTER TABLE milestone_messages ADD COLUMN attachments jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(attachments)='array');
ALTER TABLE milestone_messages DROP CONSTRAINT milestone_messages_message_check;
ALTER TABLE milestone_messages ADD CONSTRAINT milestone_messages_content_check CHECK(length(message)<=2000 AND (length(trim(message))>0 OR jsonb_array_length(attachments)>0));
