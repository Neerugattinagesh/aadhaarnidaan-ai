export interface PageContext {
  /** Sent to the assistant so "here" and "this district" make sense. */
  text: string;
  suggestions: string[];
}

const NATIONAL = [
  'Which areas do not have an Aadhaar centre?',
  'Which five states have the most centres?',
  'Which state has the lowest share of centres offering enrolment?',
  'How reliable is this data?',
];

export function describeRoute(pathname: string): PageContext {
  const p = pathname.split('/').filter(Boolean);
  switch (p[0]) {
    case 'state':
      return {
        text: p[1] ? `State dashboard for state code ${p[1]}` : 'State dashboard',
        suggestions: ['Which areas here do not have an Aadhaar centre?', 'Which districts have no enrolment centre?', 'Which five districts have the fewest centres?'],
      };
    case 'district':
      return {
        text: p[2] ? `District dashboard: state code ${p[1]}, district "${p[2]}"` : 'District dashboard',
        suggestions: ['Which areas here do not have an Aadhaar centre?', 'Which sub-districts here have no enrolment centre?', 'How many centres are in this district?'],
      };
    case 'subdistrict':
      return {
        text: p[3] ? `Sub-district dashboard: state code ${p[1]}, district "${p[2]}", sub-district "${p[3]}"` : 'Sub-district dashboard',
        suggestions: ['How many centres are in this sub-district?', 'Do any centres here offer enrolment?'],
      };
    case 'pincode':
      return {
        text: p[2] ? `Pincode dashboard: state code ${p[1]}, pincode ${p[2]}` : 'Pincode dashboard',
        suggestions: ['Where is the nearest enrolment centre?', 'How many centres are in this pincode?'],
      };
    case 'centre':
      return {
        text: p[2] ? `Centre dashboard: state code ${p[1]}, pincode ${p[2].split('-')[0]}` : 'Centre dashboard',
        suggestions: ['Where is the nearest enrolment centre to here?', 'How many other centres share this pincode?'],
      };
    default:
      return { text: 'National overview', suggestions: NATIONAL };
  }
}
