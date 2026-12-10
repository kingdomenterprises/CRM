ALTER TABLE `employees` ADD `loginName` text;--> statement-breakpoint
ALTER TABLE `employees` ADD `pwdSalt` text;--> statement-breakpoint
ALTER TABLE `employees` ADD `pwdHash` text;--> statement-breakpoint
ALTER TABLE `employees` ADD `sessionHash` text;--> statement-breakpoint
ALTER TABLE `employees` ADD `sessionUntil` integer;--> statement-breakpoint
ALTER TABLE `employees` ADD `failures` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `employees` ADD `lockedUntil` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `employees_loginName_unique` ON `employees` (`loginName`);--> statement-breakpoint
CREATE UNIQUE INDEX `employees_sessionHash_unique` ON `employees` (`sessionHash`);