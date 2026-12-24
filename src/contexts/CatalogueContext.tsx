import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { httpsCallable } from 'firebase/functions';
import {
  CATEGORIES,
  PRODUCTS,
  type CatalogueProduct,
  type CategoryId,
} from '../data/catalogue';
import { getFirebaseFunctions } from '../lib/firebase/client';
import { resolvePublicAsset } from '../utils/assetPath';
import {
  mergePublicCatalogueProducts,
  type PublicCatalogueOverridePayload,
} from '../utils/catalogueMerge';

export { mergePublicCatalogueProducts, type PublicCatalogueOverridePayload };

interface CatalogueContextValue {
  products: CatalogueProduct[];
  isSyncedFromServer: boolean;
  refreshCatalogue: () => Promise<void>;
  getProductsByCategory: (categoryId: CategoryId) => CatalogueProduct[];
  getProductBySlug: (slug: string) => CatalogueProduct | undefined;
  getRelatedProducts: (product: CatalogueProduct, limit?: number) => CatalogueProduct[];
}

const CatalogueContext = createContext<CatalogueContextValue | null>(null);

export function CatalogueProvider({ children }: { children: ReactNode }) {
  const [products, setProducts] = useState<CatalogueProduct[]>(() => PRODUCTS);
  const [isSyncedFromServer, setIsSyncedFromServer] = useState(false);

  const refreshCatalogue = useCallback(async () => {
    const functions = getFirebaseFunctions();
    if (!functions) return;
    try {
      const callable = httpsCallable<
        Record<string, never>,
        { items: PublicCatalogueOverridePayload[] }
      >(functions, 'listPublicCatalogueOverrides');
      const response = await callable({});
      const overrides = Array.isArray(response.data?.items) ? response.data.items : [];
      setProducts(mergePublicCatalogueProducts(PRODUCTS, overrides, CATEGORIES, resolvePublicAsset));
      setIsSyncedFromServer(true);
    } catch {
      // Non-fatal: preserve the verified 59-product baseline catalogue when offline or unavailable.
    }
  }, []);

  useEffect(() => {
    void refreshCatalogue();
  }, [refreshCatalogue]);

  const value = useMemo<CatalogueContextValue>(() => {
    const getProductsByCategory = (categoryId: CategoryId) =>
      products.filter((p) => p.categoryId === categoryId);

    const getProductBySlug = (slug: string) =>
      products.find((p) => p.slug === slug || p.id === slug);

    const getRelatedProducts = (product: CatalogueProduct, limit = 3) => {
      const sameCategory = products.filter(
        (candidate) => candidate.categoryId === product.categoryId && candidate.id !== product.id
      );
      if (sameCategory.length >= limit) {
        return sameCategory.slice(0, limit);
      }
      const others = products.filter(
        (candidate) => candidate.categoryId !== product.categoryId && candidate.id !== product.id
      );
      return [...sameCategory, ...others].slice(0, limit);
    };

    return {
      products,
      isSyncedFromServer,
      refreshCatalogue,
      getProductsByCategory,
      getProductBySlug,
      getRelatedProducts,
    };
  }, [products, isSyncedFromServer, refreshCatalogue]);

  return <CatalogueContext.Provider value={value}>{children}</CatalogueContext.Provider>;
}

export function useCatalogue(): CatalogueContextValue {
  const ctx = useContext(CatalogueContext);
  if (!ctx) {
    // Safe fallback if rendered outside provider
    return {
      products: PRODUCTS,
      isSyncedFromServer: false,
      refreshCatalogue: async () => {},
      getProductsByCategory: (categoryId) =>
        PRODUCTS.filter((p) => p.categoryId === categoryId),
      getProductBySlug: (slug) =>
        PRODUCTS.find((p) => p.slug === slug || p.id === slug),
      getRelatedProducts: (product, limit = 3) =>
        PRODUCTS.filter((p) => p.id !== product.id).slice(0, limit),
    };
  }
  return ctx;
}
