import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  Loader2,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { formatINR, parseINRPrice } from '../engine/netcheapestEngine.js';

function isSafeHttpUrl(raw) {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function normalizePastedUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/.*)?$/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

function looksLikeDirectImageUrl(raw) {
  const url = normalizePastedUrl(raw);
  if (!isSafeHttpUrl(url)) return false;
  try {
    const parsed = new URL(url);
    const p = parsed.pathname.toLowerCase();
    if (/\.(jpe?g|png|webp|gif|avif|bmp|jfif)$/i.test(p)) return true;
    if (/media-amazon\.com\/images\/|rukminim\d*\.flixcart\.com\/image\/|assets\.myntassets\.com\/|images-static\.nykaa\.com\//i.test(url)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function compressImageToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) {
        reject(new Error('Selected image was empty.'));
        return;
      }
      const img = new window.Image();
      img.onerror = () => resolve({ dataUrl: rawDataUrl, mime: file.type || 'image/jpeg' });
      img.onload = () => {
        const maxSide = 1280;
        let { width, height } = img;
        if (width <= maxSide && height <= maxSide && file.size <= 1.5 * 1024 * 1024) {
          resolve({ dataUrl: rawDataUrl, mime: file.type || 'image/jpeg' });
          return;
        }
        const scale = Math.min(1, maxSide / Math.max(width, height));
        width = Math.max(1, Math.round(width * scale));
        height = Math.max(1, Math.round(height * scale));
        try {
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve({ dataUrl: rawDataUrl, mime: file.type || 'image/jpeg' });
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const compressed = canvas.toDataURL('image/jpeg', 0.85);
          resolve({ dataUrl: compressed, mime: 'image/jpeg' });
        } catch {
          resolve({ dataUrl: rawDataUrl, mime: file.type || 'image/jpeg' });
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function VisualSearchSection() {
  const [selectedFile, setSelectedFile] = useState(null);
  const [imageBase64, setImageBase64] = useState('');
  const [mimeType, setMimeType] = useState('');
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [previewSrc, setPreviewSrc] = useState('');
  const [productTitle, setProductTitle] = useState('');
  const [productBrand, setProductBrand] = useState('');
  const [currentSite, setCurrentSite] = useState('');
  const [currentPriceInput, setCurrentPriceInput] = useState('');

  const [lensRedirected, setLensRedirected] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isRateLimited, setIsRateLimited] = useState(false);
  const [result, setResult] = useState(null);
  const [isDragging, setIsDragging] = useState(false);

  const [previewBroken, setPreviewBroken] = useState(false);

  const fileInputRef = useRef(null);
  const lensFormRef = useRef(null);
  const lensFileInputRef = useRef(null);
  const lensLinkRef = useRef(null);
  const autoTriggeredRef = useRef(false);

  const normalizedInputUrl = normalizePastedUrl(imageUrlInput);
  const safeLensUrl =
    normalizedInputUrl && looksLikeDirectImageUrl(normalizedInputUrl)
      ? `https://lens.google.com/uploadbyurl?url=${encodeURIComponent(normalizedInputUrl)}`
      : '';

  const submitFileToGoogleLens = useCallback((file) => {
    if (!lensFormRef.current || !lensFileInputRef.current) return;
    try {
      const dt = new DataTransfer();
      dt.items.add(file);
      lensFileInputRef.current.files = dt.files;
      lensFormRef.current.submit();
      setLensRedirected(true);
    } catch {
      // If DataTransfer is restricted, user can click the Google Lens action button below
      setLensRedirected(false);
    }
  }, []);

  const executeVisualCompare = useCallback(async (params) => {
    const hasBase64 = Boolean(params.base64 && params.base64.trim());
    const normalizedUrl = normalizePastedUrl(params.url);
    const hasUrl = Boolean(normalizedUrl && isSafeHttpUrl(normalizedUrl));
    const hasTitle = Boolean(params.title && params.title.trim().length >= 4);

    if (!hasBase64 && !hasUrl && !hasTitle) {
      setErrorMessage('Upload a product photo, paste a product or image link, or enter a product title first.');
      setIsRateLimited(false);
      return;
    }

    setIsLoading(true);
    setErrorMessage('');
    setIsRateLimited(false);
    setResult(null);

    try {
      const numericPrice = params.price ? parseINRPrice(params.price) : 0;
      const response = await fetch('/api/visual-compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: hasBase64 ? params.base64 : undefined,
          mimeType: hasBase64 ? params.mime || 'image/jpeg' : undefined,
          imageUrl: hasUrl ? normalizedUrl : undefined,
          productUrl: hasUrl ? normalizedUrl : undefined,
          productTitle: (params.title || '').trim(),
          brand: (params.brand || '').trim(),
          currentPrice: numericPrice > 0 ? numericPrice : undefined,
          currentSite: (params.site || '').trim(),
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 429 || data?.code === 'RATE_LIMITED') {
          setIsRateLimited(true);
          setErrorMessage(
            data?.error ||
              'Live AI search temporarily reached its quota limit. Wait about a minute and try again, or open the photo directly in Google Lens.'
          );
          return;
        }
        throw new Error(data?.error || 'Could not complete visual product search.');
      }

      setResult(data);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Visual search failed. Try opening your photo directly in Google Lens.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Read deep-link query params when opened from the Chrome Extension (?img=...&title=...&brand=...&price=...&site=...&auto=1)
  useEffect(() => {
    if (autoTriggeredRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const rawImgParam = (params.get('img') || '').trim();
    const imgParam = /^https?:\/\//i.test(rawImgParam) ? rawImgParam : '';
    const titleParam = (params.get('title') || '').trim();
    const brandParam = (params.get('brand') || '').trim();
    const priceParam = (params.get('price') || '').trim();
    const siteParam = (params.get('site') || '').trim();

    if (!imgParam && !titleParam) return;

    autoTriggeredRef.current = true;
    if (imgParam) {
      setImageUrlInput(imgParam);
      setPreviewSrc(imgParam);
      setSelectedFile(null);
      setImageBase64('');
      setMimeType('');
    }
    if (titleParam) setProductTitle(titleParam);
    if (brandParam) setProductBrand(brandParam);
    if (priceParam) setCurrentPriceInput(priceParam);
    if (siteParam) setCurrentSite(siteParam);

    const section = document.getElementById('visual-search');
    if (section) {
      setTimeout(() => {
        section.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 150);
    }

    // Automatically run NetCheapest Picture Search (AI + Web) right inside this web page
    executeVisualCompare({
      url: imgParam || undefined,
      title: titleParam || undefined,
      brand: brandParam || undefined,
      price: priceParam || undefined,
      site: siteParam || undefined,
    });
  }, [executeVisualCompare]);

  const handleFileSelected = async (file) => {
    if (!file) return;
    const isImageFile =
      (file.type && file.type.startsWith('image/')) ||
      /\.(jpe?g|png|webp|gif|bmp|avif|jfif)$/i.test(file.name || '');
    if (!isImageFile) {
      setErrorMessage('Please select a valid JPG, PNG, or WebP product image.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setErrorMessage('Image must be smaller than 15 MB.');
      return;
    }

    setSelectedFile(file);
    setErrorMessage('');
    setIsRateLimited(false);
    setLensRedirected(false);
    setPreviewBroken(false);

    try {
      const { dataUrl, mime } = await compressImageToDataUrl(file);
      setImageBase64(dataUrl);
      setMimeType(mime);
      setPreviewSrc(dataUrl);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not process that product photo.'
      );
    }
  };

  const handleOpenInGoogleLens = () => {
    if (selectedFile) {
      submitFileToGoogleLens(selectedFile);
      return;
    }
    if (safeLensUrl && lensLinkRef.current) {
      lensLinkRef.current.click();
      setLensRedirected(true);
      return;
    }
    setErrorMessage('Upload a product screenshot or paste a direct HTTPS product image link first.');
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    executeVisualCompare({
      base64: imageBase64,
      mime: mimeType,
      url: imageUrlInput,
      title: productTitle,
      brand: productBrand,
      price: currentPriceInput,
      site: currentSite,
    });
  };

  const clearSelectedImage = () => {
    setSelectedFile(null);
    setImageBase64('');
    setMimeType('');
    setPreviewBroken(false);
    if (normalizedInputUrl && looksLikeDirectImageUrl(normalizedInputUrl)) {
      setPreviewSrc(normalizedInputUrl);
    } else {
      setPreviewSrc('');
    }
    setErrorMessage('');
    setIsRateLimited(false);
    setLensRedirected(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <section id="visual-search" className="py-14 border-t border-[#EAE4EC] bg-[#FAF8F6]">
      {/* Hidden multipart form that sends an uploaded local photo directly to Google Lens in a new tab */}
      <form
        ref={lensFormRef}
        action="https://lens.google.com/v3/upload"
        method="POST"
        encType="multipart/form-data"
        target="_blank"
        className="hidden"
      >
        <input ref={lensFileInputRef} type="file" name="encoded_image" />
      </form>

      {/* Hidden anchor for HTTPS image URL redirect to Google Lens */}
      {safeLensUrl && (
        <a
          ref={lensLinkRef}
          href={safeLensUrl}
          target="_blank"
          rel="noreferrer"
          className="hidden"
        >
          Google Lens
        </a>
      )}

      <div className="max-w-6xl mx-auto px-6">
        <div className="mb-8">
          <p className="text-xs font-semibold text-[#5A4C73] mb-1.5">
            Picture Search · Google Lens Reference Matching
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#26212C]">
            Upload a product photo to find matching reference pictures
          </h2>
          <p className="text-sm text-[#61586E] mt-2 max-w-2xl leading-relaxed">
            Drop a screenshot or upload any photo of clothing, shoes, phones, or accessories. Your
            picture opens directly in Google Lens so you can view visually identical listings across
            shopping websites right away.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column: Reference Picture Upload Card */}
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-5 soft-card rounded-3xl p-5 sm:p-6 space-y-5"
          >
            {/* Dropzone / Preview */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-semibold text-[#3C3448]">
                  Reference product picture
                </label>
                {previewSrc && (
                  <button
                    type="button"
                    onClick={clearSelectedImage}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#7C3A32] hover:text-[#5B251E] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    Clear photo
                  </button>
                )}
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const droppedFile = e.dataTransfer.files?.[0] || null;
                  handleFileSelected(droppedFile);
                }}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`relative rounded-2xl border-2 border-dashed transition-colors cursor-pointer overflow-hidden ${
                  isDragging
                    ? 'border-[#2E7D63] bg-[#EAF7F1]/70'
                    : previewSrc
                      ? 'border-[#DFD6EC] bg-[#FAF8FB]'
                      : 'border-[#DDD4E8] bg-[#F7F4FA] hover:border-[#B6A5D4]'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const picked = e.target.files?.[0] || null;
                    handleFileSelected(picked);
                    e.target.value = '';
                  }}
                />

                {previewSrc && !previewBroken ? (
                  <div className="p-3 flex items-center gap-4">
                    <div className="w-24 h-28 rounded-xl overflow-hidden bg-white border border-[#EAE4EC] shrink-0 flex items-center justify-center">
                      <img
                        src={previewSrc}
                        alt="Reference product preview"
                        referrerPolicy="no-referrer"
                        onError={() => setPreviewBroken(true)}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#1E6049] mb-1">
                        {isLoading
                          ? 'Searching this product photo...'
                          : result
                            ? 'Product picture analyzed'
                            : 'Reference image ready'}
                      </p>
                      <p className="text-xs text-[#6B627A] leading-relaxed">
                        {imageUrlInput.trim()
                          ? 'Photo and link attached together. Click Search Picture Here to compare prices.'
                          : 'You can also paste a product link or price below, then click Search Picture Here.'}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="py-8 px-4 text-center">
                    <div className="w-11 h-11 rounded-2xl bg-[#EAF7F1] text-[#1D5E47] flex items-center justify-center mx-auto mb-3">
                      <Upload className="w-5 h-5" />
                    </div>
                    <p className="text-sm font-semibold text-[#26212C]">
                      Drop a product screenshot or click to upload
                    </p>
                    <p className="text-xs text-[#756B84] mt-1">
                      Upload a photo, paste a product or image link below, or use both together
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Product page link or HTTPS image URL (works standalone or alongside an uploaded photo) */}
            <div>
              <label
                htmlFor="visual-image-url"
                className="block text-xs font-semibold text-[#3C3448] mb-1.5"
              >
                Product link or image URL (optional)
              </label>
              <div className="flex items-center gap-2 bg-[#FAF8F6] rounded-xl px-3 py-2 border border-[#ECE6EE] focus-within:border-[#9E8CC7]">
                <Link2 className="w-4 h-4 text-[#796E88] shrink-0" />
                <input
                  id="visual-image-url"
                  type="text"
                  inputMode="url"
                  value={imageUrlInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setImageUrlInput(val);
                    setLensRedirected(false);
                    setErrorMessage('');
                    const normalized = normalizePastedUrl(val);
                    if (!imageBase64) {
                      if (normalized && looksLikeDirectImageUrl(normalized)) {
                        setPreviewBroken(false);
                        setPreviewSrc(normalized);
                      } else {
                        setPreviewSrc('');
                      }
                    }
                  }}
                  placeholder="https://www.amazon.in/... or https://.../photo.jpg"
                  className="w-full bg-transparent text-xs text-[#26212C] placeholder:text-[#8E849C] focus:outline-none"
                />
                {imageUrlInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setImageUrlInput('');
                      if (!imageBase64) {
                        setPreviewSrc('');
                        setPreviewBroken(false);
                      }
                    }}
                    aria-label="Clear link"
                    className="text-[#8E849C] hover:text-[#3C3448] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Optional Product Type & Current Price */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="visual-product-title"
                  className="block text-xs font-semibold text-[#3C3448] mb-1.5"
                >
                  Item type or title (optional)
                </label>
                <input
                  id="visual-product-title"
                  type="text"
                  value={productTitle}
                  onChange={(e) => setProductTitle(e.target.value)}
                  placeholder="e.g. clothing, shoes, phone"
                  className="w-full bg-[#FAF8F6] rounded-xl px-3 py-2 border border-[#ECE6EE] text-xs text-[#26212C] placeholder:text-[#8E849C] focus:outline-none focus:border-[#9E8CC7]"
                />
              </div>
              <div>
                <label
                  htmlFor="visual-current-price"
                  className="block text-xs font-semibold text-[#3C3448] mb-1.5"
                >
                  Price you see now (₹)
                </label>
                <input
                  id="visual-current-price"
                  type="text"
                  value={currentPriceInput}
                  onChange={(e) => setCurrentPriceInput(e.target.value)}
                  placeholder="Optional (e.g. ₹2,499)"
                  className="w-full bg-[#FAF8F6] rounded-xl px-3 py-2 border border-[#ECE6EE] text-xs font-mono tabular-nums text-[#26212C] placeholder:text-[#8E849C] focus:outline-none focus:border-[#9E8CC7]"
                />
              </div>
            </div>

            {/* Primary In-App Picture Search + Google Lens Button */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="submit"
                disabled={isLoading}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#2E7D63] hover:bg-[#23634E] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Searching Picture...
                  </>
                ) : (
                  <>
                    <Search className="w-4 h-4" />
                    Search Picture Here
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleOpenInGoogleLens}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#EDF4FC] hover:bg-[#DCEAF9] text-[#214E7A] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Camera className="w-3.5 h-3.5" />
                Google Lens
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>

            {lensRedirected && (
              <div className="rounded-2xl bg-[#EAF7F1] border border-[#C8E7D6] px-3.5 py-2.5 text-xs text-[#174D3B] leading-relaxed">
                Google Lens opened in a new tab with your reference picture. If your browser blocked
                the tab, click <strong>Google Lens</strong> above.
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="rounded-2xl bg-[#FDF0EC] border border-[#F2D4CA] p-3.5 text-xs text-[#7C3A32] leading-relaxed space-y-2"
              >
                <p className="font-medium">{errorMessage}</p>
                {isRateLimited && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        executeVisualCompare({
                          base64: imageBase64,
                          mime: mimeType,
                          url: imageUrlInput,
                          title: productTitle,
                          price: currentPriceInput,
                          site: currentSite,
                        })
                      }
                      className="px-3 py-1.5 rounded-lg bg-[#2E7D63] hover:bg-[#23634E] text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Try Again
                    </button>
                    {(selectedFile || safeLensUrl) && (
                      <button
                        type="button"
                        onClick={handleOpenInGoogleLens}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-[#E5D8EC] text-[11px] font-semibold text-[#453563] cursor-pointer"
                      >
                        Open Google Lens
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </form>

          {/* Right Column: Visual Match Explanation & Live Results */}
          <div className="lg:col-span-7">
            {!result && !isLoading && (
              <div className="rounded-3xl bg-gradient-to-br from-[#F3EFFB] via-[#EAF7F1] to-[#FDF0EC] p-7 sm:p-9 border border-[#E7E0EF]">
                <div className="w-12 h-12 rounded-2xl bg-white/90 text-[#1E6049] flex items-center justify-center mb-4 border border-[#E4DDEE]">
                  <ImageIcon className="w-6 h-6" />
                </div>
                <h3 className="font-display text-xl font-bold text-[#26212C] mb-2">
                  How picture matching finds the exact item
                </h3>
                <p className="text-sm text-[#574F63] leading-relaxed mb-5">
                  When clothing, footwear, phones, or accessories are listed under different titles
                  on different websites, searching by text alone can miss them. Uploading your
                  screenshot identifies the item automatically right here, or lets you open Google
                  Lens for visual reference listings.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-2xl bg-white/85 border border-[#EAE3F0] p-4">
                    <p className="text-xs font-bold text-[#1D5944] mb-1">1. Upload photo</p>
                    <p className="text-xs text-[#61586E] leading-relaxed">
                      Drop or select any product screenshot from your device or paste an image link.
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white/85 border border-[#EAE3F0] p-4">
                    <p className="text-xs font-bold text-[#453563] mb-1">2. Identify & match</p>
                    <p className="text-xs text-[#61586E] leading-relaxed">
                      Identifies the exact item automatically and checks Indian retail stores right
                      here.
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white/85 border border-[#EAE3F0] p-4">
                    <p className="text-xs font-bold text-[#7C3A32] mb-1">3. Compare or Lens</p>
                    <p className="text-xs text-[#61586E] leading-relaxed">
                      View lower, same, and higher prices side by side or open Google Lens anytime.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {isLoading && (
              <div className="soft-card rounded-3xl p-10 text-center">
                <div className="w-12 h-12 rounded-2xl bg-[#EAF7F1] text-[#2E7D63] flex items-center justify-center mx-auto mb-4">
                  <Loader2 className="w-6 h-6 animate-spin" />
                </div>
                <h3 className="font-display text-lg font-bold text-[#26212C] mb-1.5">
                  Inspecting your reference picture & checking Indian stores
                </h3>
                <p className="text-xs text-[#6B627A] max-w-md mx-auto leading-relaxed">
                  Comparing exact visual details and selling prices across Indian online stores...
                </p>
              </div>
            )}

            {result && !isLoading && (
              <div className="soft-card rounded-3xl p-5 sm:p-6 space-y-5">
                {/* Verdict Banner */}
                <div
                  className={`rounded-2xl p-5 border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                    result.verdictType === 'cheaper_elsewhere'
                      ? 'bg-[#EAF7F1] border-[#C8E7D6]'
                      : result.verdictType === 'lowest_here'
                        ? 'bg-[#F3EFFB] border-[#DFD5F2]'
                        : 'bg-[#EDF4FC] border-[#D1E3F7]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <CheckCircle2
                        className={`w-4 h-4 shrink-0 ${
                          result.verdictType === 'cheaper_elsewhere'
                            ? 'text-[#1E6A4E]'
                            : result.verdictType === 'lowest_here'
                              ? 'text-[#4E3B75]'
                              : 'text-[#285B8E]'
                        }`}
                      />
                      <p
                        className={`text-sm font-bold ${
                          result.verdictType === 'cheaper_elsewhere'
                            ? 'text-[#154534]'
                            : result.verdictType === 'lowest_here'
                              ? 'text-[#392959]'
                              : 'text-[#1E466E]'
                        }`}
                      >
                        {result.verdictTitle}
                      </p>
                    </div>
                    <p className="text-xs text-[#4D4559] leading-relaxed">
                      {result.verdictDetail}
                    </p>
                  </div>

                  {result.verdictType === 'cheaper_elsewhere' && result.bestMatch && (
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <p className="text-xl font-bold font-mono tabular-nums text-[#154534]">
                          {formatINR(result.bestMatch.priceINR)}
                        </p>
                        <p className="text-[11px] font-semibold text-[#1E6A4E] font-mono tabular-nums">
                          Save {formatINR(result.savings)}
                        </p>
                      </div>
                      {isSafeHttpUrl(result.bestMatch.url) && (
                        <a
                          href={result.bestMatch.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#2E7D63] hover:bg-[#23634E] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                        >
                          Open Product
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  )}

                  {result.verdictType === 'lowest_here' && result.currentPrice > 0 && (
                    <div className="text-right shrink-0">
                      <p className="text-[11px] font-semibold text-[#4E3B75]">
                        Lowest on {result.currentSite || 'current site'}
                      </p>
                      <p className="text-xl font-bold font-mono tabular-nums text-[#26212C]">
                        {formatINR(result.currentPrice)}
                      </p>
                    </div>
                  )}
                </div>

                {/* Visually Identified Product Summary */}
                <div className="rounded-2xl bg-[#FAF8FB] border border-[#EFEAF3] p-4 flex items-start gap-4">
                  {previewSrc && (
                    <div className="w-16 h-20 rounded-xl overflow-hidden bg-white border border-[#EAE4EC] shrink-0">
                      <img
                        src={previewSrc}
                        alt={result.identifiedProduct.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold text-[#6F6580]">
                      Visually identified product
                      {result.identifiedProduct.category
                        ? ` · ${result.identifiedProduct.category}`
                        : ''}
                    </p>
                    <h3 className="text-sm font-bold text-[#26212C] mt-0.5">
                      {result.identifiedProduct.name}
                    </h3>
                    {result.identifiedProduct.visualSignature && (
                      <p className="text-xs text-[#61586E] mt-1 leading-relaxed">
                        {result.identifiedProduct.visualSignature}
                      </p>
                    )}
                  </div>
                </div>

                {/* All Cross-Site Matches */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-xs font-bold text-[#3D354A]">
                      Matched listings ({result.matches.length})
                    </h4>
                    <span className="text-[11px] text-[#756B84]">
                      Sorted lowest to highest · Includes same & higher prices
                    </span>
                  </div>

                  {result.matches.length === 0 ? (
                    <div className="rounded-2xl bg-[#FDF5F2] border border-[#F5E2DC] p-5">
                      <p className="text-xs font-semibold text-[#7C3A32] mb-1">
                        No direct cross-site price listing returned yet
                      </p>
                      <p className="text-xs text-[#6E5450] leading-relaxed mb-3">
                        Click Open in Google Lens to view visually identical product listings across
                        websites.
                      </p>
                      <button
                        type="button"
                        onClick={handleOpenInGoogleLens}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2E7D63] hover:bg-[#23634E] text-white text-xs font-semibold cursor-pointer"
                      >
                        Open in Google Lens
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {result.matches.map((match, idx) => {
                        const relationClass =
                          match.relation === 'lower' || match.relation === 'lowest'
                            ? 'bg-[#EAF7F1] text-[#174D3B]'
                            : match.relation === 'same'
                              ? 'bg-[#F3EFFB] text-[#453563]'
                              : 'bg-[#FDF0EC] text-[#7C3A32]';

                        const rowBorderClass =
                          match.relation === 'lower' || match.relation === 'lowest'
                            ? 'bg-[#F4FBF7] border-[#CBEAD9]'
                            : 'bg-white border-[#EFEAF3] hover:border-[#DAD0E8]';

                        const safeHref = isSafeHttpUrl(match.url) ? match.url : '#';

                        return (
                          <div
                            key={`${match.storeName}-${match.priceINR}-${idx}`}
                            className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${rowBorderClass}`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2 mb-1">
                                <span className="text-sm font-bold text-[#26212C]">
                                  {match.storeName}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold font-mono tabular-nums ${relationClass}`}
                                >
                                  {match.relationLabel}
                                </span>
                              </div>
                              <p className="text-xs font-medium text-[#3D354A] line-clamp-1">
                                {match.productTitle}
                              </p>
                              <p className="text-[11px] text-[#756B84] mt-0.5 line-clamp-2">
                                {match.visualMatchNote}
                              </p>
                            </div>

                            <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                              <span className="text-base font-bold font-mono tabular-nums text-[#26212C]">
                                {formatINR(match.priceINR)}
                              </span>
                              <a
                                href={safeHref}
                                target="_blank"
                                rel="noreferrer"
                                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                                  match.relation === 'lower'
                                    ? 'bg-[#2E7D63] hover:bg-[#23634E] text-white'
                                    : 'bg-[#F3EFFB] hover:bg-[#E7DFF7] text-[#453563]'
                                }`}
                              >
                                {match.relation === 'lower' ? 'Open Cheaper' : 'View Site'}
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Exact-Product Store Search Links */}
                {result.storeSearchLinks && result.storeSearchLinks.length > 0 && (
                  <div className="pt-3 border-t border-[#EFEAF3]">
                    <div className="flex items-center justify-between mb-2.5">
                      <p className="text-xs font-bold text-[#3D354A]">
                        Check this exact identified product across Indian stores
                      </p>
                      {(selectedFile || safeLensUrl) && (
                        <button
                          type="button"
                          onClick={handleOpenInGoogleLens}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#214E7A] hover:underline cursor-pointer"
                        >
                          Google Lens
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {result.storeSearchLinks.map((store) => (
                        <a
                          key={store.storeName}
                          href={isSafeHttpUrl(store.url) ? store.url : '#'}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#FAF8FB] hover:bg-[#F3EFFB] border border-[#EAE4EC] text-xs font-semibold text-[#26212C] transition-colors"
                        >
                          <span className="truncate">{store.storeName}</span>
                          <ExternalLink className="w-3 h-3 text-[#6E647D] shrink-0" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {/* Verified Web Grounding Sources */}
                {result.sources.length > 0 && (
                  <div className="pt-3 border-t border-[#EFEAF3]">
                    <p className="text-[11px] font-semibold text-[#756B84] mb-2">
                      Web pages verified during search
                    </p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                      {result.sources.map((src) => (
                        <a
                          key={src.url}
                          href={src.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-[#5A4C73] hover:text-[#26212C] underline underline-offset-4 truncate max-w-[260px]"
                        >
                          <span className="truncate">{src.title}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
