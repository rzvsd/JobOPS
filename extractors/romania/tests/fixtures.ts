// Synthetic fixtures modelled on the page shapes seen on each site (Dec 2026).

/** Flattens a value into Nuxt 3 / devalue `__NUXT_DATA__` form. */
export function flattenNuxt(value: unknown): unknown[] {
  const out: unknown[] = [];
  const walk = (v: unknown): number => {
    const index = out.length;
    if (Array.isArray(v)) {
      out.push(null);
      out[index] = v.map(walk);
    } else if (v && typeof v === "object") {
      out.push(null);
      const record: Record<string, number> = {};
      for (const [key, child] of Object.entries(v)) record[key] = walk(child);
      out[index] = record;
    } else {
      out.push(v);
    }
    return index;
  };
  // Root is wrapped the way Nuxt does it.
  out.push(["ShallowReactive", 1]);
  walk(value);
  return out;
}

export function nuxtPage(jobsStore: Record<string, unknown>, extraHtml = "") {
  const data = flattenNuxt({ data: {}, state: {}, pinia: { jobs: jobsStore } });
  return `<html><body>${extraHtml}<script type="application/json" data-nuxt-data="nuxt-app" data-ssr="true" id="__NUXT_DATA__">${JSON.stringify(data)}</script></body></html>`;
}

export function ejobsItem(id: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    title: `Procurement Specialist ${id}`,
    company: { id: 7, name: "Acme SRL", slug: "acme" },
    locations: [{ cityId: 34 }, { cityId: 1 }],
    positions: 2,
    creationDate: "2026-12-07T05:00:00+02:00",
    expirationDate: "2026-12-16T00:00:00Z",
    slug: "procurement-specialist",
    ...extra,
  };
}

export const EJOBS_CITIES = [
  [1, "bucuresti", 10, "București"],
  [34, "timisoara", 44, "Timișoara"],
  [21, "iasi", 32, { ro: "Iași (Iași)", en: "Iași (Iasi)" }],
];

export function bestjobsItem(id: number, extra: Record<string, unknown> = {}) {
  return {
    id: String(id),
    slug: `buyer-${id}`,
    title: `Strategic Buyer ${id}`,
    companyName: "Beta Systems",
    locations: [{ name: "Timișoara", slug: "timisoara" }],
    salary: "",
    estimatedSalary: "1600 - 1800",
    active: true,
    hasOwnApplyUrl: false,
    ownApplyUrl: "",
    workMode: "hybrid",
    ...extra,
  };
}

export function hipoCard(
  id: number,
  title = `Buyer ${id}`,
  city = "Timisoara",
) {
  return `<div class="job-item p-3 mb-4"> <div class="row g-4"> <div class="col-12 col-sm-9 d-flex "> <div class="company-img mr-3 align-items-center"> <a href="/locuri-de-munca/locuri_de_munca/${id}/Gamma/${title.replace(/ /g, "-")}"> <img src="x.jpg" alt="Gamma"> </a> </div> <div class="text-start ps-4"> <a title="${title}" class="job-title" href="/locuri-de-munca/locuri_de_munca/${id}/Gamma/${title.replace(/ /g, "-")}"> <h5 class="mb-3">${title} </h5> </a> <p class="company-name" >
   <span >Gamma &amp; Co</span>

   </p> <div class="d-flex mb-1"> <small class="text-truncate"><i class="far fa-calendar-alt text-primary me-2"></i> 07-12-2026 </small> </div> <div class="d-flex mb-1"> <span> <span> <span class="text-truncate me-3 badge-type "><i class="fa fa-map-marker-alt text-primary me-2"></i> ${city} </span> </span> </span> </div> </div> </div> </div> </div>`;
}
