CREATE TABLE `music_discoveries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`artist_mbid` text NOT NULL,
	`artist` text NOT NULL,
	`because` text NOT NULL,
	`score` real NOT NULL,
	`album_mbid` text,
	`title` text,
	`year` integer,
	`cover` text,
	`state` text NOT NULL,
	`error` text,
	`sent_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `music_discoveries_artist_mbid_unique` ON `music_discoveries` (`artist_mbid`);--> statement-breakpoint
CREATE INDEX `music_discoveries_state_idx` ON `music_discoveries` (`state`,`score`);--> statement-breakpoint
CREATE TABLE `music_similar_artists` (
	`artist_mbid` text NOT NULL,
	`similar_mbid` text NOT NULL,
	`name` text NOT NULL,
	`score` integer NOT NULL,
	PRIMARY KEY(`artist_mbid`, `similar_mbid`)
);
--> statement-breakpoint
CREATE TABLE `music_similar_checked` (
	`artist_mbid` text PRIMARY KEY NOT NULL,
	`checked_at` integer NOT NULL
);
