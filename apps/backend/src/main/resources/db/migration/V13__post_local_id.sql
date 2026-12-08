ALTER TABLE posts ADD COLUMN local_id VARCHAR(36);
CREATE UNIQUE INDEX uq_posts_workspace_local_id ON posts (workspace_id, local_id);
