# Kingdom Enterprises CRM

A manager workspace and mobile sales portal backed by a shared D1 SQL database.

## Office setup

1. Open the site while signed in with the owner's ChatGPT account. Use the live workspace for customer and employee records. Sample records are illustrative.
2. Add employees with their names, roles and contact details. Use each salesman's own sign-in email.
3. Grant each salesman viewer access through Site sharing. Generate their personal sales access link from the CRM and send it to that employee. Links expire after seven days and can be redeemed once.
4. Record daily enquiries under Meta or Justdial. Choose the requested product, assign an employee and record the next follow-up date.
5. For a batch, open the live leads view and choose Import CSV. Select a source and product, then map the name and phone columns. Import one source/product combination per batch. The import skips matching phone/source/product combinations and reports invalid rows. Imported records receive today's date in India.
6. Salesmen open their personal link in their own signed-in browser to activate access. They can return to /sales to update the stage, notes and follow-up date of their assigned leads.

## Data and access

The API stores employees and leads in the site’s D1 binding named DB. Manager records are scoped to the signed-in account. Sales requests check the employee account, active status and assignment. Regenerating a link revokes the existing employee association until activation. Company enquiries enter through the lead form or CSV import. No Meta or Justdial credentials are required.

## Development

Install locked dependencies with npm ci, then build with npm run build. Run npm run dev for a local development server. Database schema lives in db/schema.ts. Generate new migrations with npm run db:generate. Deploy migrations in drizzle/ with the worker. For a local database, use Wrangler's d1 execute DB --local against dist/server/wrangler.json and the migration files in order.
