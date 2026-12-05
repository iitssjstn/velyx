ALTER TABLE `movies` ADD `certification` text;--> statement-breakpoint
ALTER TABLE `movies` ADD `min_age` integer;--> statement-breakpoint
ALTER TABLE `movies` ADD `rating_checked_at` integer;--> statement-breakpoint
ALTER TABLE `sessions` ADD `profile_id` integer REFERENCES users(id) ON UPDATE no action ON DELETE cascade;--> statement-breakpoint
ALTER TABLE `shows` ADD `certification` text;--> statement-breakpoint
ALTER TABLE `shows` ADD `min_age` integer;--> statement-breakpoint
ALTER TABLE `shows` ADD `rating_checked_at` integer;--> statement-breakpoint
ALTER TABLE `users` ADD `owner_id` integer REFERENCES users(id) ON UPDATE no action ON DELETE cascade;--> statement-breakpoint
ALTER TABLE `users` ADD `pin_hash` text;--> statement-breakpoint
ALTER TABLE `users` ADD `max_age` integer;--> statement-breakpoint
ALTER TABLE `users` ADD `color` text;