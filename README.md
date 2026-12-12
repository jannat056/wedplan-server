# WedPlan Server

Backend REST API server for the WedPlan wedding planning and service booking platform, built with Node.js, Express, and MongoDB.

## Project Structure

- `index.js` — Application entry point, middleware setup, and route mounting
- `package.json` & `package-lock.json` — Dependencies and npm scripts
- `test.http` — HTTP requests for testing API endpoints
- `config/db.js` — Database connection configuration
- `models/User.js` — User schema/model definition
- `middleware/authMiddleware.js` — Authentication and role/access verification middleware
- `controllers/authController.js` — Authentication and user-related request handlers
- `controllers/serviceController.js` — Wedding service management handlers
- `controllers/bookingController.js` — Service booking request and status handlers
- `controllers/paymentController.js` — Payment and subscription handlers
- `routes/authRoutes.js` — Authentication API routes
- `routes/serviceRoutes.js` — Service API routes
- `routes/bookingRoutes.js` — Booking API routes
- `routes/paymentRoutes.js` — Payment API routes

## Environment Variables

Create a `.env` file in the server root directory with the environment variables required by your setup (without committing `.env` to version control):

- `PORT`
- `MONGODB_URI`
- `CLIENT_URL`
- Auth / token secret keys
- Payment / Stripe keys

## Local Development

1. Install dependencies:
   npm install
2. Configure `.env` in the root of `wedplan-server`.
3. Start the server:
   npm start
