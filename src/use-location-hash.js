import { useEffect, useState, useCallback, useMemo } from './packages.js';
import { parseHash, setHash } from './hash.js';

export const useLocationHash = () => {
  const [hash, setHashState] = useState(window.location.hash);
  const onChange = useCallback((e) => {
    setHashState(window.location.hash);
  }, [setHashState]);
  useEffect(() => {
    window.addEventListener("hashchange", onChange, false);
    return () => {
      window.removeEventListener("hashchange", onChange, false);
    };
  }, [onChange]);
  return hash;
};

export const useLocationHashQueryParams = () => {
  const hash = useLocationHash();
  return useMemo(() => {
    const { slug, params: queryParams } = parseHash(hash);
    const updateQueryParams = (newParams) => {
      const newQueryParams = new URLSearchParams(queryParams);
      Object.entries(newParams).forEach(([key, value]) => {
        if (value === null) {
          newQueryParams.delete(key);
        } else {
          newQueryParams.set(key, value);
        }
      });
      setHash(slug, newQueryParams);
    };
    return { queryParams, updateQueryParams };
  }, [hash]);
};
