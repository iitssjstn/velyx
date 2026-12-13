CREATE TABLE `upcoming_episodes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`show_id` integer NOT NULL,
	`season_number` integer NOT NULL,
	`episode_number` integer NOT NULL,
	`title` text,
	`overview` text,
	`translations` text,
	`air_date` text,
	`runtime` integer,
	`still_path` text,
	FOREIGN KEY (`show_id`) REFERENCES `shows`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `upcoming_show_se_idx` ON `upcoming_episodes` (`show_id`,`season_number`,`episode_number`);