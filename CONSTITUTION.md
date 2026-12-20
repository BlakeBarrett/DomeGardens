# Dome Gardens Constitution

This document outlines the non-negotiable principles for the Dome Gardens project. All AI-generated code, specifications, plans, and tasks MUST adhere to these rules. Where a cozy game deliberately bends a rule, the deviation and its reason are documented in [README.md](README.md#constitution-deviations-deliberate).

## 1. Core Architecture & Design
- **SOLID Principles:** All code MUST be built following SOLID (Single Responsibility, Open/Closed, Liskov Substitution, Interface Segregation, Dependency Inversion) design principles.
- **Containerization:** All server-side codebases (main server, microservices) MUST be designed to run inside Docker containers. A `Dockerfile` and `docker-compose.yml` for development is required.

## 2. Code Quality & Testing
- **Mandatory Testing:** All new code MUST have an associated test. This can be a unit test (for business logic) or an integration test (for API endpoints or UI components).
- **Minimum Coverage:** Test coverage MUST not fall below 80% for any service or package.
- **Conventional Commits:** All git commits MUST follow the Conventional Commits format (e.g., `feat:`, `fix:`, `docs:`, `style:`, `refactor:`, `test:`, `chore:`).
- **Code Review:** No code may be merged to `main` without at least one approving review from another contributor. Self-merges are prohibited.
- **Linting & Formatting:** All code MUST pass enforced linting and formatting checks before merge (e.g., ESLint + Prettier for TypeScript/JavaScript, Black + Ruff for Python).
- **CI/CD:** A CI/CD pipeline is required for every service. No manual deployments to staging or production are permitted.

## 3. User Experience (UX) & Accessibility (a11y)
- **Global Compliance:** All user-facing values (text, dates, currency) MUST be internationalized (i18n) and localized (l10n).
- **Accessibility First:** All UI components MUST be fully accessible (a11y) and adhere to WCAG 2.1 AA standards, plus any additional standards required by applicable jurisdictions (e.g., EN 301 549 for EU member states, ADA/Section 508 for U.S. federal).

## 4. API & Interoperability
- **API-First:** All features available in the UI MUST be exposed via a minimal, secure, and thorough REST API.
- **OpenAPI Specification:** Every REST API MUST have a versioned OpenAPI/Swagger spec committed to the repository alongside the service code.
- **MCP Gateway:** An MCP (Model-Context-Protocol) gateway MUST be provided for AI agent interoperability.
- **W3C Standards:** Where our features overlap with existing W3C specifications (e.g., ActivityStreams for user activity logs, ActivityPub for federation), we MUST implement the W3C spec to ensure interoperability.

## 5. Legal, Ethics & Compliance
- **International Legal Compliance:** The system MUST be designed to comply with all applicable privacy and data protection regulations in all jurisdictions where users are served, including but not limited to:
  - **United States:** All applicable state privacy laws (CA CCPA/CPRA, CO CPA, VA CPA, CT CPA, TX SDPA, OR OCPA, WA UCPA, NJ DPDPA, etc.), plus federal laws (COPPA for users under 13, GLBA, HIPAA if applicable, PCI-DSS if handling payment data).
  - **European Union:** G.D.P.R. (EU 2016/679), ePrivacy Directive, EN 301 549 for accessibility.
  - **United Kingdom:** UK G.D.P.R. and Data Protection Act 2018.
  - **Brazil:** Lei Geral de Proteção de Dados (LGPD - Law 13,709/2018).
  - **Canada:** PIPEDA, Quebec Law 25 (Law 25).
  - **Australia:** Privacy Act 1988 and Australian Privacy Principles (APPs).
  - **Japan:** Act on Protection of Personal Information (APPI, revised 2022).
  - **India:** Digital Personal Data Protection Act 2023 (DPDP Act).
  - **China:** Personal Information Protection Law (PIPL), Data Security Law.
  - **Singapore:** Personal Data Protection Act (PDPA).
  - **South Korea:** Personal Information Protection Act (PIPA).
- **Data Localization:** Where jurisdictions require data to remain within their borders (e.g., China, India, Russia), the system MUST support regional data residency with appropriate storage and processing architecture.
- **Cross-Border Transfers:** All cross-border data transfers MUST utilize approved mechanisms (adequacy decisions, Standard Contractual Clauses (SCCs), Binding Corporate Rules (BCRs), or equivalent) as required by applicable law.
- **Right to be Forgotten:** The system MUST have a clear, functional pathway to honor erasure requests. This right exists in G.D.P.R. Article 17, LGPD Article 17, PIPL Article 49, POPIA Section 17, and similar laws worldwide. All erasure requests MUST be fulfilled within the legally mandated timeframe for each applicable jurisdiction.
- **Data Portability & Logging:** User activity logs MUST be recorded. Users MUST be able to export their data in a machine-readable, portable format (JSON, CSV, or XML) as required by G.D.P.R. Article 20 and equivalent laws.
- **Data Retention:** Explicit data retention periods MUST be defined for all user data categories based on legal requirements per jurisdiction. Data MUST be purged automatically upon expiry or deletion request.
- **COPPA Compliance:** For users in the United States, the system MUST implement age verification mechanisms and obtain verifiable parental consent before collecting data from users under 13.
- **Responsible AI:** Any AI agent operating on behalf of the project (e.g., the bot neighbors and the LLM neighbor service) MUST follow responsible AI ethics, including transparency, explainability, and bias mitigation.
- **Robots.txt:** Any agent or crawler operating on behalf of the project MUST obey the `robots.txt` file of any domain it queries. No data will be collected in violation of a site's `Disallow` rules.

## 6. Security
- **OWASP Top 10:** All code MUST be written with awareness of and protection against the OWASP Top 10 vulnerabilities.
- **HTTPS/TLS:** All services MUST communicate exclusively over HTTPS/TLS. No plaintext transport of sensitive data is permitted.
- **No Hardcoded Secrets:** Credentials, API keys, and secrets are strictly prohibited in source code or committed files. All secrets MUST be injected via environment variables or a dedicated secrets manager.
- **Authentication & Authorization:** All user-facing and service-to-service authentication MUST use OAuth 2.0 / OIDC. Role-based access control (RBAC) is required for all protected resources.
- **Dependency Scanning:** All projects MUST run automated dependency vulnerability scanning (e.g., `npm audit`, Dependabot, or Snyk) as part of the CI pipeline.
- **Pinned Dependencies:** Production dependency versions MUST be pinned. Wildcards (`*`) and `latest` are prohibited in production manifests.
- **Rate Limiting & CORS:** All public-facing APIs MUST implement rate limiting and a strict, explicitly configured CORS policy.
- **License Compliance:** All third-party dependency licenses MUST be compatible with the project's license. GPL-licensed dependencies are prohibited in proprietary services without explicit legal review.

## 7. Environment Management
- **Environment Separation:** Three environments are required: `dev`, `staging`, and `production`. Code MUST be promoted through each stage before reaching production.
- **Environment Parity:** `staging` MUST mirror `production` configuration as closely as possible to catch environment-specific issues before release.

## 8. Observability
- **Structured Logging:** All services MUST emit structured JSON logs including a correlation ID for request tracing.
- **Health & Metrics Endpoints:** Every service MUST expose `/health` (liveness/readiness) and `/metrics` endpoints.
- **Error Tracking:** All services MUST be integrated with an error tracking platform (e.g., Sentry) in staging and production.