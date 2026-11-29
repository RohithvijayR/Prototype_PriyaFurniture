import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { ADMIN_MODULES, type AdminModuleId } from '../../utils/adminNavigation';

interface AdminModulePlaceholderPageProps {
  moduleId: Exclude<AdminModuleId, 'dashboard'>;
}

export function AdminModulePlaceholderPage({ moduleId }: AdminModulePlaceholderPageProps) {
  const moduleConfig = ADMIN_MODULES[moduleId];
  const Icon = moduleConfig.icon;

  return (
    <div className="space-y-6">
      {/* Module Header */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#D9CBB8]">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-white border border-[#D9CBB8] flex items-center justify-center text-[#9B4D17] shrink-0 mt-0.5">
            <Icon className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#586070] mb-1">
              {moduleConfig.groupLabel} · Planned module
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-medium text-[#202735] leading-tight">
              {moduleConfig.label}
            </h1>
            <p className="mt-2 text-sm text-[#586070] max-w-2xl leading-relaxed">
              {moduleConfig.summary}
            </p>
          </div>
        </div>

        <Link
          to="/admin"
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-[#D9CBB8] bg-white text-[#202735] hover:border-[#202735] transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Back to Dashboard</span>
        </Link>
      </section>

      {/* Honest Placeholder Notice & Planned Scope */}
      <section className="bg-white border border-[#D9CBB8] rounded-xl">
        <div className="px-5 sm:px-6 py-4 border-b border-[#E9E0D3] flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-[#202735]">Module Status</h2>
          <span className="text-xs text-[#9B4D17] font-medium">
            Not yet available · Foundation placeholder
          </span>
        </div>

        <div className="px-5 sm:px-6 py-6 space-y-6">
          <p className="text-sm text-[#586070] leading-relaxed max-w-3xl">
            The <span className="font-medium text-[#202735]">{moduleConfig.label}</span> module is
            reserved as part of the Priya Furniture ERP Admin UI foundation. No operational data is
            being read, modified, or simulated on this screen yet.
          </p>

          {moduleConfig.plannedScope.length > 0 && (
            <div className="pt-5 border-t border-[#E9E0D3]">
              <h3 className="text-xs font-medium text-[#202735] mb-3">
                Planned Capabilities for Upcoming Phases
              </h3>
              <ul className="divide-y divide-[#E9E0D3] border-y border-[#E9E0D3]">
                {moduleConfig.plannedScope.map((item, idx) => (
                  <li
                    key={item}
                    className="py-3 flex items-baseline gap-3 text-sm text-[#586070]"
                  >
                    <span className="font-mono text-xs text-[#9B4D17] tabular-nums shrink-0">
                      0{idx + 1}.
                    </span>
                    <span className="leading-relaxed">{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
