ALTER TABLE `artifacts` ADD `visibility` text DEFAULT 'team' NOT NULL;--> statement-breakpoint
CREATE INDEX `artifacts_visibility_idx` ON `artifacts` (`visibility`);