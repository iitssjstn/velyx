CREATE TABLE `music_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`mbid` text NOT NULL,
	`artist_mbid` text NOT NULL,
	`title` text NOT NULL,
	`artist` text NOT NULL,
	`year` integer,
	`cover` text,
	`state` text NOT NULL,
	`error` text,
	`decline_reason` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `music_requests_user_idx` ON `music_requests` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `music_requests_mbid_idx` ON `music_requests` (`mbid`);--> statement-breakpoint
ALTER TABLE `music_albums` ADD `mbid` text;--> statement-breakpoint
ALTER TABLE `music_albums` ADD `fetched_cover` text;--> statement-breakpoint
ALTER TABLE `music_albums` ADD `metadata_checked_at` integer;--> statement-breakpoint
ALTER TABLE `music_artists` ADD `mbid` text;