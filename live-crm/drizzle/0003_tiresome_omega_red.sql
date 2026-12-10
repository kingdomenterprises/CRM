CREATE TABLE `financeDocuments` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`type` text NOT NULL,
	`serial` integer NOT NULL,
	`date` text NOT NULL,
	`payload` text NOT NULL,
	`subtotalPaise` integer NOT NULL,
	`taxPaise` integer NOT NULL,
	`totalPaise` integer NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`requestId` text NOT NULL,
	`requestHash` text NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `finance_number` ON `financeDocuments` (`owner`,`type`,`serial`);--> statement-breakpoint
CREATE UNIQUE INDEX `finance_request` ON `financeDocuments` (`owner`,`requestId`);--> statement-breakpoint
CREATE INDEX `finance_owner_date` ON `financeDocuments` (`owner`,`date`);