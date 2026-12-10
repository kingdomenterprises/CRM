CREATE TABLE `employees` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`name` text NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`designation` text DEFAULT 'Salesman' NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`account` text,
	`invitationHash` text,
	`invitationExpires` integer
);
--> statement-breakpoint
CREATE INDEX `employees_owner` ON `employees` (`owner`);--> statement-breakpoint
CREATE INDEX `employees_account` ON `employees` (`account`);--> statement-breakpoint
CREATE UNIQUE INDEX `employees_invitation` ON `employees` (`invitationHash`);--> statement-breakpoint
CREATE TABLE `leads` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`name` text NOT NULL,
	`phone` text NOT NULL,
	`location` text DEFAULT '' NOT NULL,
	`source` text NOT NULL,
	`product` text NOT NULL,
	`stage` text NOT NULL,
	`employeeId` text,
	`notes` text DEFAULT '' NOT NULL,
	`followUp` text DEFAULT '' NOT NULL,
	`date` text NOT NULL,
	`updatedAt` text NOT NULL,
	FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `leads_owner_date` ON `leads` (`owner`,`date`);--> statement-breakpoint
CREATE INDEX `leads_assignment` ON `leads` (`employeeId`);