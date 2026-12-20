import { Link, useLocation } from 'react-router-dom';

// Opens the position card over the page you are on
export default function PositionLink({ id, ...props }) {
  const behind = useLocation();
  return <Link to={`/positions/${id}`} state={{ behind }} {...props} />;
}
