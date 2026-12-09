PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_seerr_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`seerr_id` integer,
	`via` text DEFAULT 'seerr' NOT NULL,
	`media_type` text NOT NULL,
	`tmdb_id` integer NOT NULL,
	`title` text NOT NULL,
	`poster_path` text,
	`seasons` text,
	`state` text NOT NULL,
	`error` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_seerr_requests`("id", "user_id", "seerr_id", "media_type", "tmdb_id", "title", "poster_path", "state", "created_at", "updated_at") SELECT "id", "user_id", "seerr_id", "media_type", "tmdb_id", "title", "poster_path", "state", "created_at", "updated_at" FROM `seerr_requests`;--> statement-breakpoint
DROP TABLE `seerr_requests`;--> statement-breakpoint
ALTER TABLE `__new_seerr_requests` RENAME TO `seerr_requests`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `seerr_requests_user_idx` ON `seerr_requests` (`user_id`,`created_at`);