# ViFlow Software Testing Strategy

## 1. Project Overview

ViFlow is a hostel visitor access management application designed to improve visitor registration, resident invitations, and access verification at hostel gates.

The system supports four roles: Visitor, Resident, Guard, and Admin.

## 2. Testing Objectives

- Verify that application features meet their functional requirements.
- Identify defects before they affect users.
- Verify that role-based access control is enforced.
- Validate API responses and database operations.
- Ensure that fixes do not break existing functionality.
- Evaluate application reliability and usability.

## 3. Testing Types

- Functional testing
- Positive and negative testing
- Boundary value testing
- API testing
- Integration testing
- Database validation
- Security and authorization testing
- Regression testing
- Automated end-to-end testing

## 4. Testing Approach

Most checks are automated, in three layers:

| Layer | Tool | What it checks |
|---|---|---|
| Unit | Vitest | Pure logic: status changes, dates, matching, parsing |
| Integration | Vitest | API routes against a real PostgreSQL database, with only the login replaced |
| End-to-end | Playwright | Complete flows in a browser against the running application |

The unit, integration and Chromium end-to-end tests run on every pull request. A fixed defect gets a test that fails without the fix where possible.

Manual tests cover what automation does not. Each has defined preconditions, steps, expected results, and an execution status. Defects are documented, investigated, fixed where appropriate, and retested.

Current coverage and known gaps are in [test-summary.md](test-summary.md).

## 5. Test Environment

- Application: Next.js (pages and API routes in one application), versions in `package.json`
- Database: PostgreSQL 16 or newer, with a separate test database
- Automated tests: Vitest and Playwright
- Manual API testing: Postman
- Source control and automated checks: Git, GitHub and GitHub Actions

## 6. Test Data and Safety

Testing will use fictional visitor and resident data in a development environment. Credentials, identification documents, and other sensitive information will not be committed to the repository.

## 7. Entry and Exit Criteria

Entry criteria:
- The feature is available in the development environment.
- Requirements and expected behavior are understood.
- Required test data is available.

Exit criteria:
- Planned tests have been executed or their status explained.
- Critical defects have been addressed or formally documented.
- Fixes have been retested.
- Relevant regression tests have passed.