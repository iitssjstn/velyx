CREATE TABLE `user_notices` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`kind` text NOT NULL,
	`media_type` text NOT NULL,
	`tmdb_id` integer NOT NULL,
	`title` text NOT NULL,
	`poster_path` text,
	`reason` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`read_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `user_notices_user_idx` ON `user_notices` (`user_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `seerr_requests` ADD `decline_reason` text;--> statement-breakpoint
ALTER TABLE `seerr_requests` ADD `told_at` integer;--> statement-breakpoint
UPDATE `seerr_requests` SET `told_at` = `updated_at` WHERE `state` = 'available';--> statement-breakpoint
INSERT OR IGNORE INTO `settings` (`key`, `value`) SELECT 'requests', '{"via":"seerr","autoApprove":false,"radarr":{"qualityProfileId":null,"rootFolder":""},"sonarr":{"qualityProfileId":null,"rootFolder":""}}' WHERE EXISTS (SELECT 1 FROM `users`);
