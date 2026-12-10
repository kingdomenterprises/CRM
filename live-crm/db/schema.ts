import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const employees = sqliteTable("employees", {
  id: text().primaryKey(),
  owner: text().notNull(),
  name: text().notNull(),
  phone: text().notNull().default(""),
  email: text().notNull().default(""),
  loginName: text().unique(),
  pwdSalt: text(),
  pwdHash: text(),
  sessionHash: text().unique(),
  sessionUntil: integer(),
  failures: integer().notNull().default(0),
  lockedUntil: integer().notNull().default(0),
  accessRole: text().notNull().default("Salesman"),
  designation: text().notNull().default("Salesman"),
  active: integer().notNull().default(1),
  account: text(),
  invitationHash: text(),
  invitationExpires: integer(),
}, table => [
  index("employees_owner").on(table.owner),
  index("employees_account").on(table.account),
  uniqueIndex("employees_invitation").on(table.invitationHash),
]);

export const leads = sqliteTable("leads", {
  id: text().primaryKey(),
  owner: text().notNull(),
  name: text().notNull(),
  phone: text().notNull(),
  location: text().notNull().default(""),
  source: text().notNull(),
  product: text().notNull(),
  stage: text().notNull(),
  employeeId: text().references(() => employees.id),
  notes: text().notNull().default(""),
  followUp: text().notNull().default(""),
  date: text().notNull(),
  updatedAt: text().notNull(),
}, table => [
  index("leads_owner_date").on(table.owner, table.date),
  index("leads_assignment").on(table.employeeId),
]);

export const financeDocuments = sqliteTable("financeDocuments", {
  id: text().primaryKey(),
  owner: text().notNull(),
  type: text().notNull(),
  serial: integer().notNull(),
  date: text().notNull(),
  payload: text().notNull(),
  subtotalPaise: integer().notNull(),
  taxPaise: integer().notNull(),
  totalPaise: integer().notNull(),
  version: integer().notNull().default(1),
  requestId: text().notNull(),
  requestHash: text().notNull(),
  createdAt: text().notNull(),
  updatedAt: text().notNull(),
}, table => [
  uniqueIndex("finance_number").on(table.owner, table.type, table.serial),
  uniqueIndex("finance_request").on(table.owner, table.requestId),
  index("finance_owner_date").on(table.owner, table.date),
]);
