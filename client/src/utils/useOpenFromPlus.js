import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

// The + menu in the top bar comes here with `state.add`: open the form, once for each click.
export default function useOpenFromPlus(openForm) {
  const { state, pathname, key } = useLocation();
  const navigate = useNavigate();
  const openedFor = useRef(null);
  useEffect(() => {
    if (!state?.add || openedFor.current === key) return;
    openedFor.current = key;
    openForm();
    navigate(pathname, { replace: true, state: null }); // so a refresh doesn't open it again
  }, [state, key, pathname, navigate, openForm]);
}
