import { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import axios from 'axios';
import ProductCard from '../components/ProductCard';
import SkeletonCard from '../components/SkeletonCard';

const SearchScreen = () => {
  const location = useLocation();
  const navigate = useNavigate();
  
  // Extract query params from URL
  const queryParams = new URLSearchParams(location.search);
  const initialCategory = queryParams.get('category') || 'All';
  const initialSearch = queryParams.get('search') || '';
  const initialMinPrice = queryParams.get('minPrice') || '';
  const initialMaxPrice = queryParams.get('maxPrice') || '';
  const initialInStock = queryParams.get('inStock') === 'true';
  const initialIsAi = queryParams.get('ai') === 'true';

  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  // Filter States
  const [category, setCategory] = useState(initialCategory);
  const [searchKeyword, setSearchKeyword] = useState(initialSearch);
  const [minPrice, setMinPrice] = useState(initialMinPrice);
  const [maxPrice, setMaxPrice] = useState(initialMaxPrice);
  const [inStock, setInStock] = useState(initialInStock);
  const [isAiMode, setIsAiMode] = useState(initialIsAi);
  const [aiInsights, setAiInsights] = useState(null);
  const [isMobileFiltersOpen, setIsMobileFiltersOpen] = useState(false);

  const categories = ['All', 'Jewelry', 'Home Decor', 'Candles', 'Apparel', 'Accessories', 'Gifts', 'General', 'New', 'BestSellers'];

  const fetchAiProducts = async (query) => {
    try {
      setLoading(true);
      setError(null);
      const { data } = await axios.get(`/api/products/ai-search?q=${encodeURIComponent(query)}`);
      setProducts(data.products || []);
      setAiInsights(data.parsedFilters || null);
      setPage(1);
      setTotalPages(1);
      setLoading(false);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to perform AI semantic search');
      setLoading(false);
    }
  };

  useEffect(() => {
    // If URL changes via footer links, update local state
    const currentCategory = queryParams.get('category') || 'All';
    const currentSearch = queryParams.get('search') || '';
    const currentMinPrice = queryParams.get('minPrice') || '';
    const currentMaxPrice = queryParams.get('maxPrice') || '';
    const currentInStock = queryParams.get('inStock') === 'true';
    const currentIsAi = queryParams.get('ai') === 'true';
    
    if (currentCategory !== category) setCategory(currentCategory);
    if (currentSearch !== searchKeyword) setSearchKeyword(currentSearch);
    if (currentMinPrice !== minPrice) setMinPrice(currentMinPrice);
    if (currentMaxPrice !== maxPrice) setMaxPrice(currentMaxPrice);
    if (currentInStock !== inStock) setInStock(currentInStock);
    setIsAiMode(currentIsAi);
    
    if (currentIsAi && currentSearch) {
      fetchAiProducts(currentSearch);
    } else {
      setAiInsights(null);
      fetchProducts(1, currentCategory, currentSearch, currentMinPrice, currentMaxPrice, currentInStock);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  const fetchProducts = async (pageNumber = 1, cat = category, search = searchKeyword, min = minPrice, max = maxPrice, stock = inStock) => {
    try {
      setLoading(true);
      setError(null);
      
      let url = `/api/products?page=${pageNumber}&limit=12`;
      if (cat !== 'All') url += `&category=${cat}`;
      if (search) url += `&search=${search}`;
      if (min) url += `&minPrice=${min}`;
      if (max) url += `&maxPrice=${max}`;
      if (stock) url += `&inStock=true`;

      const { data } = await axios.get(url);
      
      setProducts(data.data);
      setPage(data.page);
      setTotalPages(data.totalPages);
      setLoading(false);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to fetch products');
      setLoading(false);
    }
  };

  const handleFilterApply = (newCat) => {
    setCategory(newCat);
    // We update the local state but do not instantly navigate. 
    // Wait, the original behavior navigated instantly. I'll maintain that for categories.
    setPage(1);
    const params = new URLSearchParams();
    if (newCat !== 'All') params.set('category', newCat);
    if (searchKeyword) params.set('search', searchKeyword);
    if (minPrice) params.set('minPrice', minPrice);
    if (maxPrice) params.set('maxPrice', maxPrice);
    if (inStock) params.set('inStock', 'true');
    navigate(`/search?${params.toString()}`);
    setIsMobileFiltersOpen(false);
  };

  const applyAllFilters = (e) => {
    if (e) e.preventDefault();
    setPage(1);
    const params = new URLSearchParams();
    if (category !== 'All') params.set('category', category);
    if (searchKeyword) params.set('search', searchKeyword);
    if (minPrice) params.set('minPrice', minPrice);
    if (maxPrice) params.set('maxPrice', maxPrice);
    if (inStock) params.set('inStock', 'true');
    navigate(`/search?${params.toString()}`);
    setIsMobileFiltersOpen(false);
  };

  const handleSearchChange = (e) => {
    e.preventDefault();
    applyAllFilters();
  };

  const FilterSidebar = () => (
    <div className="space-y-5">
      {/* Search Input */}
      <div>
        <h3 className="text-sm font-bold text-accent-gold mb-3 uppercase tracking-wider">Search</h3>
        <form onSubmit={handleSearchChange} className="relative mb-3">
          <input
            type="text"
            value={searchKeyword}
            onChange={(e) => setSearchKeyword(e.target.value)}
            placeholder="Search products..."
            className="w-full bg-bg-base border border-accent-gold/30 rounded-lg pl-4 pr-10 py-3 min-h-12 text-text-primary focus:outline-none focus:border-accent-gold transition-colors text-sm"
          />
          <button type="submit" className="absolute right-3 top-1/2 -translate-y-1/2 text-accent-gold">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
          </button>
        </form>
        
        {/* Popular Searches Pills */}
        <div className="flex flex-wrap gap-2">
          {['Rings', 'Gold', 'Gift', 'Necklace'].map((term) => (
            <button
              key={term}
              onClick={(e) => {
                e.preventDefault();
                setSearchKeyword(term);
                // We don't automatically submit here, but we could by wrapping in a timeout or relying on a dedicated function
              }}
              className="px-3 py-1 text-[10px] font-bold uppercase tracking-widest rounded-full border border-accent-gold/20 text-text-secondary hover:bg-accent-gold hover:text-bg-base hover:border-accent-gold transition-colors"
            >
              {term}
            </button>
          ))}
        </div>
      </div>

      {/* Categories */}
      <div>
        <h3 className="text-sm font-bold text-accent-gold mb-3 uppercase tracking-wider">Categories</h3>
        <ul className="space-y-1">
          {categories.map((c) => (
            <li key={c}>
              <button
                onClick={() => handleFilterApply(c)}
                className={`text-sm transition-colors flex items-center justify-between w-full min-h-10 group ${
                  category === c ? 'text-accent-gold font-bold' : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <span>{c === 'BestSellers' ? 'Bestsellers' : c}</span>
                {category === c && (
                  <svg className="w-4 h-4 text-accent-gold" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" /></svg>
                )}
              </button>
            </li>
          ))}
        </ul>
      </div>

      {/* Advanced Filters */}
      <div>
        <h3 className="text-sm font-bold text-accent-gold mb-3 uppercase tracking-wider">Price & Availability</h3>
        
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <input 
              type="number" 
              placeholder="Min ₹"
              value={minPrice}
              onChange={(e) => setMinPrice(e.target.value)}
              className="w-1/2 bg-bg-base border border-accent-gold/30 rounded-lg px-3 py-2 text-text-primary focus:outline-none focus:border-accent-gold transition-colors text-sm"
            />
            <span className="text-text-secondary">-</span>
            <input 
              type="number" 
              placeholder="Max ₹"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              className="w-1/2 bg-bg-base border border-accent-gold/30 rounded-lg px-3 py-2 text-text-primary focus:outline-none focus:border-accent-gold transition-colors text-sm"
            />
          </div>
          
          <label className="flex items-center gap-3 cursor-pointer mt-4">
            <div className="relative flex items-center">
              <input 
                type="checkbox" 
                checked={inStock}
                onChange={(e) => setInStock(e.target.checked)}
                className="peer sr-only"
              />
              <div className="w-5 h-5 border border-accent-gold/50 rounded flex items-center justify-center bg-bg-base peer-checked:bg-accent-gold peer-checked:border-accent-gold transition-colors">
                <svg className={`w-3.5 h-3.5 text-bg-base ${inStock ? 'opacity-100' : 'opacity-0'} transition-opacity`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" /></svg>
              </div>
            </div>
            <span className="text-sm text-text-secondary hover:text-text-primary transition-colors">In Stock Only</span>
          </label>
          
          <button 
            onClick={applyAllFilters}
            className="w-full mt-2 bg-surface border border-accent-gold/50 text-accent-gold hover:bg-accent-gold hover:text-bg-base font-bold py-3 rounded-lg transition-colors text-sm"
          >
            Apply Filters
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="animate-fade-in py-8 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto min-h-screen flex flex-col">
      
      {/* Header & Mobile Filter Button */}
      <div className="flex flex-col md:flex-row md:items-end justify-between mb-6 pb-4 border-b border-accent-gold/20 gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-3xl md:text-4xl font-serif font-extrabold text-text-primary tracking-tight">
              {isAiMode ? '✨ AI Smart Search' : (category === 'All' ? (searchKeyword ? 'Search Results' : 'All Products') : category === 'BestSellers' ? 'Bestsellers' : category)}
            </h1>
            {isAiMode && (
              <span className="text-xs uppercase tracking-widest font-bold bg-accent-gold/15 text-accent-gold border border-accent-gold/30 px-3 py-1 rounded-full">
                AI Powered
              </span>
            )}
          </div>
          {searchKeyword && (
            <p className="text-text-secondary mt-2">
              Showing results for <span className="text-text-primary font-semibold">"{searchKeyword}"</span>
            </p>
          )}
        </div>

        {/* AI Mode Toggle & Mobile Filter Button */}
        <div className="flex items-center gap-3">
          {searchKeyword && (
            <button
              onClick={() => {
                const params = new URLSearchParams(location.search);
                if (isAiMode) {
                  params.delete('ai');
                } else {
                  params.set('ai', 'true');
                }
                navigate(`/search?${params.toString()}`);
              }}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all duration-300 border ${
                isAiMode 
                  ? 'bg-accent-gold text-bg-base border-accent-gold shadow-md' 
                  : 'bg-surface text-accent-gold border-accent-gold/40 hover:bg-accent-gold/10'
              }`}
            >
              <span>✨</span>
              <span>{isAiMode ? 'AI Search Active' : 'Enable AI Search'}</span>
            </button>
          )}

          {/* Mobile Filter Button */}
          <button 
            onClick={() => setIsMobileFiltersOpen(true)}
            className="md:hidden flex items-center justify-center gap-2 bg-surface border border-accent-gold/40 text-text-primary px-4 py-2 min-h-12 rounded-lg font-bold focus:outline-none"
          >
            <svg className="w-5 h-5 text-accent-gold" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" /></svg>
            Filters
          </button>
        </div>
      </div>

      {/* AI Insights Chip Bar */}
      {isAiMode && aiInsights && (
        <div className="mb-6 p-4 rounded-xl bg-surface border border-accent-gold/20 flex flex-wrap items-center gap-2 text-xs text-text-secondary animate-fade-in">
          <span className="font-bold text-accent-gold uppercase tracking-wider flex items-center gap-1.5 mr-2">
            <span>✨</span> Extracted Intent:
          </span>
          {aiInsights.detectedCategory && (
            <span className="px-2.5 py-1 rounded bg-bg-base border border-accent-gold/30 text-text-primary font-medium">
              Category: <strong className="text-accent-gold">{aiInsights.detectedCategory}</strong>
            </span>
          )}
          {aiInsights.maxPrice && (
            <span className="px-2.5 py-1 rounded bg-bg-base border border-accent-gold/30 text-text-primary font-medium">
              Max Budget: <strong className="text-accent-gold">≤ ₹{aiInsights.maxPrice}</strong>
            </span>
          )}
          {aiInsights.minPrice && (
            <span className="px-2.5 py-1 rounded bg-bg-base border border-accent-gold/30 text-text-primary font-medium">
              Min Budget: <strong className="text-accent-gold">≥ ₹{aiInsights.minPrice}</strong>
            </span>
          )}
          {aiInsights.keywords && (
            <span className="px-2.5 py-1 rounded bg-bg-base border border-accent-gold/30 text-text-primary font-medium">
              Keywords: <strong className="text-text-primary">"{aiInsights.keywords}"</strong>
            </span>
          )}
        </div>
      )}

      <div className="flex flex-col md:flex-row gap-10 flex-grow">
        
        {/* Desktop Sidebar */}
        <aside className="hidden md:block w-64 shrink-0 border-r border-accent-gold/10 pr-8">
          <FilterSidebar />
        </aside>

        {/* Product Grid */}
        <div className="flex-grow flex flex-col">
          {loading ? (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-3 gap-4 md:gap-8">
              {[...Array(6)].map((_, i) => <SkeletonCard key={i} />)}
            </div>
          ) : error ? (
            <div className="flex-grow flex flex-col items-center justify-center py-20 text-center">
              <svg className="w-16 h-16 text-red-500 mb-4 opacity-80" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
              <h3 className="text-xl font-bold text-text-primary mb-2">Oops! Something went wrong.</h3>
              <p className="text-text-secondary">{error}</p>
            </div>
          ) : products.length === 0 ? (
            <div className="flex-grow flex flex-col items-center justify-center py-20 text-center">
              <div className="w-20 h-20 bg-accent-gold/10 rounded-full flex items-center justify-center mb-6">
                <svg className="w-10 h-10 text-accent-gold opacity-80" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
              </div>
              <h3 className="text-2xl font-serif font-bold text-text-primary mb-2">No products found</h3>
              <p className="text-text-secondary max-w-md mx-auto mb-6">
                We couldn't find anything matching your current filters. Try removing some filters or adjusting your search.
              </p>
              <button 
                onClick={() => {
                  setSearchKeyword('');
                  handleFilterApply('All');
                }}
                className="bg-surface border border-accent-gold text-accent-gold hover:bg-accent-gold hover:text-bg-base font-bold py-2 px-6 min-h-12 rounded-lg transition-colors"
              >
                Clear All Filters
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-3 gap-4 md:gap-8 mb-12">
                {products.map((product) => (
                  <ProductCard key={product._id} product={product} />
                ))}
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="mt-auto flex justify-center items-center gap-2 pt-8 border-t border-accent-gold/10">
                  <button
                    onClick={() => fetchProducts(page - 1)}
                    disabled={page === 1}
                    className="w-12 h-12 flex items-center justify-center rounded-lg border border-accent-gold/30 text-accent-gold hover:bg-accent-gold hover:text-bg-base disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-accent-gold transition-colors"
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" /></svg>
                  </button>
                  
                  {[...Array(totalPages)].map((_, i) => (
                    <button
                      key={i}
                      onClick={() => fetchProducts(i + 1)}
                      className={`w-12 h-12 flex items-center justify-center rounded-lg border transition-colors ${
                        page === i + 1 
                          ? 'bg-accent-gold border-accent-gold text-bg-base font-bold' 
                          : 'border-accent-gold/30 text-text-secondary hover:text-accent-gold hover:border-accent-gold'
                      }`}
                    >
                      {i + 1}
                    </button>
                  ))}

                  <button
                    onClick={() => fetchProducts(page + 1)}
                    disabled={page === totalPages}
                    className="w-12 h-12 flex items-center justify-center rounded-lg border border-accent-gold/30 text-accent-gold hover:bg-accent-gold hover:text-bg-base disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-accent-gold transition-colors"
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" /></svg>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Mobile Filter Bottom Sheet Overlay */}
      {isMobileFiltersOpen && typeof document !== 'undefined' && createPortal(
        <div className="md:hidden fixed inset-0 z-[100] flex flex-col justify-end">
          <div 
            className="absolute inset-0 bg-black/80 backdrop-blur-sm transition-opacity"
            onClick={() => setIsMobileFiltersOpen(false)}
          ></div>
          
          <div className="relative bg-bg-secondary w-full rounded-t-3xl p-6 shadow-2xl border-t border-accent-gold/30 animate-slide-up max-h-[85vh] overflow-y-auto">
            <div className="w-12 h-1 bg-accent-gold/30 rounded-full mx-auto mb-6"></div>
            
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-xl font-serif font-bold text-accent-gold">Filters & Search</h2>
              <button 
                onClick={() => setIsMobileFiltersOpen(false)}
                className="p-2 min-w-12 min-h-12 flex items-center justify-center text-text-secondary hover:text-text-primary bg-surface rounded-full"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
            
            <FilterSidebar />
            
            <button 
              onClick={() => setIsMobileFiltersOpen(false)}
              className="w-full mt-8 bg-accent-gold text-bg-base font-bold py-4 min-h-12 rounded-xl shadow-lg"
            >
              Show Results
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default SearchScreen;
