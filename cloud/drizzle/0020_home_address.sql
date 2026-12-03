ALTER TABLE `servers` ADD `home_address` text;--> statement-breakpoint
ALTER TABLE `servers` ADD `home_port` integer;--> statement-breakpoint
ALTER TABLE `servers` ADD `home_dns_ready` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `servers` ADD `home_tls_ready` integer DEFAULT false NOT NULL;