CREATE TABLE `music_albums` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`library_id` integer NOT NULL,
	`artist_id` integer NOT NULL,
	`key` text NOT NULL,
	`title` text NOT NULL,
	`sort_title` text NOT NULL,
	`year` integer,
	`genre` text,
	`cover_file` text,
	`cover_track_id` integer,
	`compilation` integer DEFAULT false NOT NULL,
	`added_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`library_id`) REFERENCES `libraries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`artist_id`) REFERENCES `music_artists`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `music_albums_key_idx` ON `music_albums` (`library_id`,`artist_id`,`key`);--> statement-breakpoint
CREATE INDEX `music_albums_sort_idx` ON `music_albums` (`library_id`,`sort_title`);--> statement-breakpoint
CREATE INDEX `music_albums_added_idx` ON `music_albums` (`library_id`,`added_at`);--> statement-breakpoint
CREATE TABLE `music_artists` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`library_id` integer NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`sort_name` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`library_id`) REFERENCES `libraries`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `music_artists_key_idx` ON `music_artists` (`library_id`,`key`);--> statement-breakpoint
CREATE INDEX `music_artists_sort_idx` ON `music_artists` (`library_id`,`sort_name`);--> statement-breakpoint
CREATE TABLE `music_favorites` (
	`user_id` integer NOT NULL,
	`kind` text NOT NULL,
	`item_id` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`user_id`, `kind`, `item_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `music_plays` (
	`user_id` integer NOT NULL,
	`track_id` integer NOT NULL,
	`count` integer DEFAULT 1 NOT NULL,
	`played_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`user_id`, `track_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`track_id`) REFERENCES `music_tracks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `music_plays_recent_idx` ON `music_plays` (`user_id`,`played_at`);--> statement-breakpoint
CREATE TABLE `music_tracks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`library_id` integer NOT NULL,
	`album_id` integer NOT NULL,
	`artist_id` integer NOT NULL,
	`artist_name` text NOT NULL,
	`title` text NOT NULL,
	`disc` integer,
	`number` integer,
	`year` integer,
	`genre` text,
	`duration_sec` real,
	`path` text NOT NULL,
	`size` integer NOT NULL,
	`mtime_ms` integer NOT NULL,
	`codec` text,
	`container` text,
	`bitrate` integer,
	`sample_rate` integer,
	`bit_depth` integer,
	`channels` integer,
	`has_picture` integer DEFAULT false NOT NULL,
	`probe_error` text,
	`added_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`library_id`) REFERENCES `libraries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`album_id`) REFERENCES `music_albums`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`artist_id`) REFERENCES `music_artists`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `music_tracks_path_unique` ON `music_tracks` (`path`);--> statement-breakpoint
CREATE INDEX `music_tracks_album_idx` ON `music_tracks` (`album_id`,`disc`,`number`);--> statement-breakpoint
CREATE INDEX `music_tracks_artist_idx` ON `music_tracks` (`artist_id`);--> statement-breakpoint
CREATE INDEX `music_tracks_library_idx` ON `music_tracks` (`library_id`);