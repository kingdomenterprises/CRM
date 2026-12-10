-- Initial migration for a new Neon PostgreSQL database.
BEGIN;
CREATE TABLE "employees" (
	"id" text PRIMARY KEY NOT NULL,
	"owner" text NOT NULL,
	"name" text NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"designation" text DEFAULT 'Salesman' NOT NULL,
	"active" integer DEFAULT 1 NOT NULL,
	"account" text,
	"invitationHash" text,
	"invitationExpires" bigint
);


CREATE INDEX "employees_owner" ON "employees" ("owner");

CREATE INDEX "employees_account" ON "employees" ("account");

CREATE UNIQUE INDEX "employees_invitation" ON "employees" ("invitationHash");

CREATE TABLE "leads" (
	"id" text PRIMARY KEY NOT NULL,
	"owner" text NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"location" text DEFAULT '' NOT NULL,
	"source" text NOT NULL,
	"product" text NOT NULL,
	"stage" text NOT NULL,
	"employeeId" text,
	"notes" text DEFAULT '' NOT NULL,
	"followUp" text DEFAULT '' NOT NULL,
	"date" text NOT NULL,
	"updatedAt" text NOT NULL,
	FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON UPDATE no action ON DELETE no action
);


CREATE INDEX "leads_owner_date" ON "leads" ("owner","date");

CREATE INDEX "leads_assignment" ON "leads" ("employeeId");
ALTER TABLE "employees" ADD "accessRole" text DEFAULT 'Salesman' NOT NULL;
ALTER TABLE "employees" ADD "loginName" text;

ALTER TABLE "employees" ADD "pwdSalt" text;

ALTER TABLE "employees" ADD "pwdHash" text;

ALTER TABLE "employees" ADD "sessionHash" text;

ALTER TABLE "employees" ADD "sessionUntil" bigint;

ALTER TABLE "employees" ADD "failures" integer DEFAULT 0 NOT NULL;

ALTER TABLE "employees" ADD "lockedUntil" bigint DEFAULT 0 NOT NULL;

CREATE UNIQUE INDEX "employees_loginName_unique" ON "employees" ("loginName");

CREATE UNIQUE INDEX "employees_sessionHash_unique" ON "employees" ("sessionHash");
CREATE TABLE "financeDocuments" (
	"id" text PRIMARY KEY NOT NULL,
	"owner" text NOT NULL,
	"type" text NOT NULL,
	"serial" integer NOT NULL,
	"date" text NOT NULL,
	"payload" text NOT NULL,
	"subtotalPaise" bigint NOT NULL,
	"taxPaise" bigint NOT NULL,
	"totalPaise" bigint NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"requestId" text NOT NULL,
	"requestHash" text NOT NULL,
	"createdAt" text NOT NULL,
	"updatedAt" text NOT NULL
);


CREATE UNIQUE INDEX "finance_number" ON "financeDocuments" ("owner","type","serial");

CREATE UNIQUE INDEX "finance_request" ON "financeDocuments" ("owner","requestId");

CREATE INDEX "finance_owner_date" ON "financeDocuments" ("owner","date");
COMMIT;
