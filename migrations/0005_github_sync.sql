-- The revision detects edits while a backup is being transferred, including from another tab.
CREATE TABLE workspace_sync (
  id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL DEFAULT 0 CHECK(revision>=0),
  saved_revision INTEGER, repository TEXT, remote_sha TEXT
);
INSERT INTO workspace_sync(id) VALUES(1);
CREATE TRIGGER sync_accounts_insert AFTER INSERT ON accounts BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_accounts_update AFTER UPDATE ON accounts BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_accounts_delete AFTER DELETE ON accounts BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_installation_insert AFTER INSERT ON installation BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_installation_update AFTER UPDATE ON installation BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_installation_delete AFTER DELETE ON installation BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_account_events_insert AFTER INSERT ON account_events BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_account_events_update AFTER UPDATE ON account_events BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_account_events_delete AFTER DELETE ON account_events BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_collections_insert AFTER INSERT ON collections BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_collections_update AFTER UPDATE ON collections BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_collections_delete AFTER DELETE ON collections BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_trades_insert AFTER INSERT ON trades BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_trades_update AFTER UPDATE ON trades BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_trades_delete AFTER DELETE ON trades BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_exits_insert AFTER INSERT ON exits BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_exits_update AFTER UPDATE ON exits BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_exits_delete AFTER DELETE ON exits BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_audit_insert AFTER INSERT ON audit BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_audit_update AFTER UPDATE ON audit BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_audit_delete AFTER DELETE ON audit BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_plans_insert AFTER INSERT ON plans BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_plans_update AFTER UPDATE ON plans BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_plans_delete AFTER DELETE ON plans BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_chain_snapshots_insert AFTER INSERT ON chain_snapshots BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_chain_snapshots_update AFTER UPDATE ON chain_snapshots BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_chain_snapshots_delete AFTER DELETE ON chain_snapshots BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_snapshot_chunks_insert AFTER INSERT ON snapshot_chunks BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_snapshot_chunks_update AFTER UPDATE ON snapshot_chunks BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER sync_snapshot_chunks_delete AFTER DELETE ON snapshot_chunks BEGIN
  UPDATE workspace_sync SET revision=revision+1 WHERE id=1;
END;
