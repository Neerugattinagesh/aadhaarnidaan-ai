import { AlertCircle } from 'lucide-react';

export default function DataError({ message }: { message: string }) {
  return (
    <div role="alert" className="panel mx-auto max-w-2xl">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-red-700">
        <AlertCircle size={20} aria-hidden /> The centre data could not be loaded
      </h2>
      <p className="mt-2 text-sm text-slate-700">{message}</p>
      <p className="mt-3 text-sm text-slate-700">
        Generate the data files from your spreadsheet, then reload this page:
      </p>
      <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-sky-100">npm run data -- "C:\path\to\NationalWide-CentersData.xlsx"</pre>
    </div>
  );
}
