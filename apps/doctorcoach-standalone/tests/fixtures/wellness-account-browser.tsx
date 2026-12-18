import React from 'react';
import {createRoot} from 'react-dom/client';
import {themeTokens,themePresets} from '../../lib/advanced-theme';
import {LanguageProvider} from '../../components/language-provider';
import {PreWorkoutReadiness} from '../../components/pre-workout-readiness';
import {StaffAccessBoundary} from '../../components/wellness-account';
import {WellnessWorkspace} from '../../components/wellness-workspace';
import '../../app/wellness.css';
import '../../app/globals.css';
import '../../app/theme.css';
import '../../app/care.css';
import '../../app/appearance.css';
import '../../app/language.css';
import '../../app/palettes.css';
import '../../app/full-color-themes.css';
import '../../app/advanced-themes.css';
import '../../app/trainee-ux.css';
import '../../app/apple-premium.css';
const appearance=themePresets.find(p=>p.appearance.mode==='light')!.appearance;
document.documentElement.dataset.customTheme='true';document.documentElement.dataset.palette=appearance.palette;
for(const [key,value] of Object.entries(themeTokens(appearance)))document.documentElement.style.setProperty(key,value);
const pre=new URLSearchParams(location.search).has('pre');
createRoot(document.getElementById('root')!).render(<LanguageProvider><main style={{maxWidth:960,margin:'auto',padding:16}}>
 {new URLSearchParams(location.search).has('staff')?<StaffAccessBoundary>
  <div data-private-sibling>Synthetic staff-only detail</div>
  <WellnessWorkspace clientId="synthetic-patient" mode="nutrition" initialNutritionTab="followup"/>
 </StaffAccessBoundary>:pre?<PreWorkoutReadiness ownerId="synthetic-A" onBlocked={()=>{}} disabled={false} onPending={()=>{}}/>:<WellnessWorkspace mode={new URLSearchParams(location.search).has("nutrition")?"nutrition":"recovery"} initialTab="readiness"/>}
</main></LanguageProvider>);
