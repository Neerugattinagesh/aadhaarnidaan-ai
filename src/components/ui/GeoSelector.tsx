import { useNavigate } from 'react-router-dom';
import type { Centre } from '@/types';
import { api } from '@/services/api';
import { useManifest } from '@/hooks/useData';
import { sortCentres } from '@/data/aggregate';
import { firstAt, paths, type Level } from '@/utils/routes';

interface Props {
  level: Level;
  code: string;
  /** All centres of the current state. */
  centres: Centre[];
  district?: string;
  sub?: string;
  pin?: string;
  centreId?: string;
}

const uniq = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));

/** Cascading selectors. Changing a parent jumps to its first child, so a page is never empty. */
export default function GeoSelector({ level, code, centres, district, sub, pin, centreId }: Props) {
  const navigate = useNavigate();
  const manifest = useManifest();

  const inDistrict = centres.filter((c) => c.district === district);
  const districts = uniq(centres.map((c) => c.district));
  const subs = uniq(inDistrict.map((c) => c.subDistrict));
  const pins = uniq(inDistrict.map((c) => c.pin));
  const inPin = inDistrict.filter((c) => c.pin === pin);

  const changeState = async (newCode: string) => {
    const data = await api.stateData(newCode);
    navigate(firstAt(level, newCode, sortCentres(data.centres)));
  };
  const changeDistrict = (name: string) =>
    navigate(firstAt(level, code, sortCentres(centres.filter((c) => c.district === name))));
  const changePin = (p: string) =>
    navigate(level === 'pincode' ? paths.pincode(code, p) : firstAt('centre', code, sortCentres(centres.filter((c) => c.pin === p))));

  const showDistrict = level !== 'state';
  return (
    <>
      <label className="sr-only" htmlFor="sel-state">State</label>
      <select id="sel-state" className="select" value={code} onChange={(e) => void changeState(e.target.value)}>
        {[...(manifest.data?.states ?? [])]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((s) => (
            <option key={s.code} value={s.code}>{s.name}</option>
          ))}
      </select>

      {showDistrict && (
        <>
          <label className="sr-only" htmlFor="sel-district">District</label>
          <select id="sel-district" className="select max-w-[11rem]" value={district} onChange={(e) => changeDistrict(e.target.value)}>
            {districts.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </>
      )}

      {level === 'subdistrict' && (
        <>
          <label className="sr-only" htmlFor="sel-sub">Sub-district</label>
          <select
            id="sel-sub"
            className="select max-w-[11rem]"
            value={sub}
            onChange={(e) => navigate(paths.subdistrict(code, district!, e.target.value))}
          >
            {subs.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </>
      )}

      {(level === 'pincode' || level === 'centre') && (
        <>
          <label className="sr-only" htmlFor="sel-pin">Pincode</label>
          <select id="sel-pin" className="select" value={pin} onChange={(e) => changePin(e.target.value)}>
            {pins.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        </>
      )}

      {level === 'centre' && (
        <>
          <label className="sr-only" htmlFor="sel-centre">Centre</label>
          <select id="sel-centre" className="select max-w-[15rem]" value={centreId} onChange={(e) => navigate(paths.centre(code, e.target.value))}>
            {inPin.map((c) => (
              <option key={c.id} value={c.id}>{c.village} · {c.operator}</option>
            ))}
          </select>
        </>
      )}
    </>
  );
}
