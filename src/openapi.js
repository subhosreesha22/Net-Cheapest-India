export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'NetCheapest India API',
    version: '2.8.0',
    description:
      'Full-stack Indian e-commerce price comparison, zero-trust backend price verification, canonical product matching (Transformers.js SBERT + CLIP + Random Forest + Exact TreeSHAP), Cloud SQL PostgreSQL + pgvector similarity search, automated price tracking, and watchlist alerts.',
  },
  servers: [{ url: '/', description: 'Current server origin' }],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'Firebase JWT',
      },
    },
  },
  paths: {
    '/api/health': {
      get: {
        summary: 'System health, ML warm-up state, cache, and database readiness',
        responses: { '200': { description: 'Health payload' } },
      },
    },
    '/api/canonical-compare': {
      post: {
        summary: 'Zero-trust canonical cross-retailer price comparison (used by web app and Chrome extension)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['title'],
                properties: {
                  title: { type: 'string' },
                  brand: { type: 'string' },
                  category: { type: 'string' },
                  currentSite: { type: 'string' },
                  currentSiteId: { type: 'string' },
                  currentPrice: { type: 'number', description: 'Untrusted client hint — independently verified on backend' },
                  currentUrl: { type: 'string' },
                  imageUrl: { type: 'string' },
                  forceRefresh: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Verified stores, isolated unverifiedOffers, unavailableStores, canonicalId, and genuine price history',
          },
        },
      },
    },
    '/api/compare-product': {
      post: {
        summary: 'Compare a product across Indian stores with live backend verification',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['title'],
                properties: {
                  title: { type: 'string' },
                  brand: { type: 'string' },
                  category: { type: 'string' },
                  referencePrice: { type: 'number' },
                  forceRefresh: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Verified cross-retailer comparison payload' } },
      },
    },
    '/api/visual-compare': {
      post: {
        summary: 'Visual product identification and cross-store comparison using Gemini Vision + CLIP guard',
        responses: { '200': { description: 'Visual comparison matches and store links' } },
      },
    },
    '/api/ml/match': {
      post: {
        summary: 'Hybrid SBERT + Random Forest product pair match classification with Exact TreeSHAP explanations',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['titleA', 'titleB'],
                properties: {
                  titleA: { type: 'string' },
                  titleB: { type: 'string' },
                  brandA: { type: 'string' },
                  brandB: { type: 'string' },
                  priceA: { type: 'number' },
                  priceB: { type: 'number' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Match classification, validated threshold, and Exact TreeSHAP contributions' } },
      },
    },
    '/api/ml/verify-visual-match': {
      post: {
        summary: 'Verify candidate product images using CLIP ViT-B/32 (512-dim) and 64-bin foreground RGB color histogram',
        responses: { '200': { description: 'Per-candidate CLIP and color similarity scores' } },
      },
    },
    '/api/ml/predict-price': {
      post: {
        summary: 'Gradient-Boosted INR price forecast with Exact TreeSHAP (requires >= 5 genuine historical points)',
        responses: { '200': { description: 'Forecast payload or COLLECTING_DATA gate' } },
      },
    },
    '/api/ml/similar': {
      post: {
        summary: 'Semantic product similarity search via PostgreSQL pgvector (384-dim SBERT)',
        responses: { '200': { description: 'Top similar catalog products' } },
      },
    },
    '/api/ml/similar-image': {
      post: {
        summary: 'Visual product similarity search via PostgreSQL pgvector (512-dim CLIP)',
        responses: { '200': { description: 'Top visually similar catalog products' } },
      },
    },
    '/api/ml/evaluation': {
      get: {
        summary: 'Live ML evaluation report (5-fold CV, 75/25 hold-out, traditional baselines, per-product chronological regression, dataset provenance)',
        responses: { '200': { description: 'Complete evaluation metrics' } },
      },
    },
    '/api/watchlist': {
      get: {
        summary: 'List authenticated user saved watchlist items',
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Watchlist items' }, '401': { description: 'Unauthorized' } },
      },
      post: {
        summary: 'Create or update a watchlist price drop alert',
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Saved watchlist item' }, '401': { description: 'Unauthorized' } },
      },
    },
    '/api/watchlist/{id}': {
      patch: {
        summary: 'Update target INR price or notification preferences',
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Updated item' } },
      },
      delete: {
        summary: 'Delete a watchlist item',
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Deleted confirmation' } },
      },
    },
    '/api/alerts': {
      get: {
        summary: 'Fetch triggered price drop alert notifications for the authenticated user',
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Alert notifications list' } },
      },
    },
    '/api/tracker/run': {
      post: {
        summary: 'Trigger an immediate verified price-check cycle for the authenticated user watchlist',
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Tracker run summary and updated items' } },
      },
    },
  },
};
