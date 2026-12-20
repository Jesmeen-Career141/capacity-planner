import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import Positions from './Positions';
import PositionTabs from '../components/PositionTabs';
import HeaderFilter from '../components/HeaderFilter';
import { taOptions } from '../utils/taColors';
import { getActiveTAs } from '../api/tas';
import { useLiveRefresh } from '../hooks/useLiveRefresh';

// Every open position: both lists, one above the other. The number cards on the TA Board open it too.
export default function PositionsOverview() {
  useLiveRefresh();
  const [params, setParams] = useSearchParams();
  const status = params.get('status');
  const title = params.get('flag') === 'reAssign' ? 'Re-assign' : status === 'A&P' ? 'Active (A&P)' : status || 'All open positions';

  const { data: tas = [] } = useQuery({ queryKey: ['tas', 'active'], queryFn: () => getActiveTAs().then(res => res.data) });

  const choose = (field, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(field, value);
    else next.delete(field);
    setParams(next, { replace: true });
  };

  return (
    <div className="positions-overview">
      <PositionTabs />
      <div className="positions-overview-head">
        <h1>{title}</h1>
        <div className="positions-overview-filters">
          <input
            type="search"
            aria-label="Search both lists"
            placeholder="Search both lists"
            value={params.get('search') || ''}
            onChange={(e) => choose('search', e.target.value)}
          />
          <HeaderFilter options={taOptions(tas)} value={params.get('assignee') || ''} onChange={value => choose('assignee', value)} label="TA" showLabel />
          {params.size > 0 && <button type="button" onClick={() => setParams({}, { replace: true })}>Clear</button>}
        </div>
      </div>
      <Positions half />
      <Positions half isEngagedMode />
    </div>
  );
}
