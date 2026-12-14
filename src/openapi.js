export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'NetCheapest India API',
    version: '2.6.0',
    description:
      'Indian retail INR price comparison platform with Gemini Vision, PyTorch CLIP + Sentence-BERT embeddings in PostgreSQL pgvector, Random Forest product matching, XGBoost INR price forecasting, SHAP Explainable AI, Redis caching, automated price tracking, and real-time drop alerts.',
  },
  servers: [{ url: '/', description: 'Current NetCheapest India Server' }],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'Firebase ID Token (JWT)',
      },
    },
  },
  paths: {
    '/api/compare-product': {
      post: {
        tags: ['Price Comparison'],
        summary: 'Compare live INR prices across Indian stores with ML match scoring, SHAP explanations & genuine price history',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['title'],
                properties: {
                  title: { type: 'string', example: 'Nike Air Force 1 07 Sneakers For Men' },
                  brand: { type: 'string', example: 'Nike' },
                  category: { type: 'string', example: 'Shoes' },
                  referencePrice: { type: 'number', example: 7495 },
                  forceSnapshot: { type: 'boolean', example: false },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Verified store comparison, genuine PostgreSQL price history, ML match scores, and XGBoost forecast (when >= 5 genuine records exist)' },
        },
      },
    },
    '/api/visual-compare': {
      post: {
        tags: ['Price Comparison'],
        summary: 'Visual product identification & cross-store comparison (Gemini Vision + CLIP embeddings)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  productTitle: { type: 'string' },
                  brand: { type: 'string' },
                  currentSite: { type: 'string' },
                  currentPrice: { type: 'number' },
                  imageUrl: { type: 'string' },
                  imageBase64: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { 200: { description: 'Identified product, verified Indian retail matches, and store search links' } },
      },
    },
    '/api/ml/match': {
      post: {
        tags: ['ML & Explainable AI'],
        summary: 'Classify whether two Indian product listings match using Sentence-BERT + Random Forest + SHAP',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['titleA', 'titleB'],
                properties: {
                  titleA: { type: 'string', example: 'Apple iPhone 15 128GB Black' },
                  titleB: { type: 'string', example: 'APPLE iPhone 15 (Black, 128 GB)' },
                  brandA: { type: 'string', example: 'Apple' },
                  brandB: { type: 'string', example: 'Apple' },
                  priceA: { type: 'number', example: 69900 },
                  priceB: { type: 'number', example: 68999 },
                },
              },
            },
          },
        },
        responses: { 200: { description: 'Match classification, confidence score, SBERT cosine similarity, and SHAP feature attributions' } },
      },
    },
    '/api/ml/predict-price': {
      post: {
        tags: ['ML & Explainable AI'],
        summary: 'Forecast next INR price & Buy Now or Wait advice using XGBoost + SHAP (strictly requires >= 5 genuine history records)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['historyPrices'],
                properties: {
                  historyPrices: {
                    type: 'array',
                    items: { type: 'number' },
                    example: [7495, 7395, 7295, 7195, 7095],
                  },
                  targetMonth: { type: 'integer', minimum: 1, maximum: 12 },
                },
              },
            },
          },
        },
        responses: { 200: { description: 'XGBoost forecast and SHAP attributions, or collecting-data notice when < 5 records' } },
      },
    },
    '/api/ml/similar': {
      post: {
        tags: ['Vector Search (pgvector)'],
        summary: 'Find semantically similar tracked products in PostgreSQL pgvector using Transformers.js Sentence-BERT (or optional FastAPI)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['query'],
                properties: {
                  query: { type: 'string', example: 'wireless noise cancelling headphones' },
                  limit: { type: 'integer', default: 6 },
                },
              },
            },
          },
        },
        responses: { 200: { description: 'Top similar products ranked by pgvector cosine similarity' } },
      },
    },
    '/api/ml/similar-image': {
      post: {
        tags: ['Vector Search (pgvector)'],
        summary: 'Find visually similar tracked products using in-process Transformers.js CLIP (512-dim) and PostgreSQL pgvector',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['imageBase64'],
                properties: {
                  imageBase64: { type: 'string', description: 'Base64-encoded PNG/JPG/WebP product image' },
                  mimeType: { type: 'string', example: 'image/jpeg' },
                  limit: { type: 'integer', default: 6 },
                },
              },
            },
          },
        },
        responses: { 200: { description: 'Top visually similar products ranked by CLIP pgvector cosine similarity' } },
      },
    },
    '/api/ml/evaluation': {
      get: {
        tags: ['ML & Explainable AI'],
        summary: 'Retrieve real trained model evaluation metrics (Accuracy, Precision, Recall, F1, Confusion Matrix, MAE, RMSE, R2)',
        responses: { 200: { description: 'Live model evaluation metrics from trained Random Forest and XGBoost models' } },
      },
    },
    '/api/watchlist': {
      get: {
        tags: ['Watchlist & Alerts'],
        security: [{ BearerAuth: [] }],
        summary: 'List authenticated user watchlists persisted in PostgreSQL',
        responses: { 200: { description: 'User watchlist items' }, 401: { description: 'Unauthorized' } },
      },
      post: {
        tags: ['Watchlist & Alerts'],
        security: [{ BearerAuth: [] }],
        summary: 'Create or update a product price-drop watchlist alert',
        responses: { 200: { description: 'Saved watchlist item' }, 401: { description: 'Unauthorized' } },
      },
    },
    '/api/watchlist/{id}': {
      patch: {
        tags: ['Watchlist & Alerts'],
        security: [{ BearerAuth: [] }],
        summary: 'Update target INR price or email/browser notification settings',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: 'Updated watchlist item' }, 401: { description: 'Unauthorized' } },
      },
      delete: {
        tags: ['Watchlist & Alerts'],
        security: [{ BearerAuth: [] }],
        summary: 'Delete a watchlist item owned by the signed-in user',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { 200: { description: 'Deleted confirmation' }, 401: { description: 'Unauthorized' } },
      },
    },
    '/api/alerts': {
      get: {
        tags: ['Watchlist & Alerts'],
        security: [{ BearerAuth: [] }],
        summary: 'Fetch triggered email and browser price-drop notifications for the signed-in user',
        responses: { 200: { description: 'Alert history' }, 401: { description: 'Unauthorized' } },
      },
    },
    '/api/tracker/run': {
      post: {
        tags: ['Automated Price Tracking'],
        security: [{ BearerAuth: [] }],
        summary: 'Trigger a genuine live price refresh across the signed-in user watchlist and dispatch triggered alerts',
        responses: { 200: { description: 'Tracking cycle summary and triggered alerts' }, 401: { description: 'Unauthorized' } },
      },
    },
    '/api/health': {
      get: {
        tags: ['System'],
        summary: 'API health check',
        responses: { 200: { description: 'Service status' } },
      },
    },
  },
};
