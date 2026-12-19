import React from 'react';
import {createRoot} from 'react-dom/client';
import {themeTokens,themePresets} from '../../lib/advanced-theme';
import {LanguageProvider} from '../../components/language-provider';
import {PreWorkoutReadiness} from '../../components/pre-workout-readiness';
import {StaffAccessBoundary,StaffFileAccess} from '../../components/wellness-account';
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
function StaffRefresh(){
 const [medical,setMedical]=React.useState(true);
 const [coach,setCoach]=React.useState(false);
 const [viewer,setViewer]=React.useState('synthetic-staff');
 const [roster,setRoster]=React.useState('synthetic-staff');
 return <StaffAccessBoundary>
  <div data-private-sibling>Synthetic staff-only detail</div>
  <StaffFileAccess rosterViewerId={roster} access={{viewerId:viewer,viewerRole:coach?'coach':'clinician',canViewMedical:medical,canViewNutrition:false,canPlanNutrition:false}}>
   <input data-private-draft/>
   <button data-change-roster onClick={()=>setRoster('synthetic-second')}>Switch roster account</button>
   <button data-change-both onClick={()=>{setViewer('synthetic-second');setRoster('synthetic-second');}}>Switch both accounts</button>
   <button data-change-grant onClick={()=>setMedical(false)}>Remove medical access</button>
   <button data-change-role onClick={()=>setCoach(true)}>Change role</button>
  </StaffFileAccess>
 </StaffAccessBoundary>;
}
createRoot(document.getElementById('root')!).render(<LanguageProvider><main style={{maxWidth:960,margin:'auto',padding:16}}>
 {new URLSearchParams(location.search).has('refresh')?<StaffRefresh/>:new URLSearchParams(location.search).has('staff')?<StaffAccessBoundary>
  <div data-private-sibling>Synthetic staff-only detail</div>
  <StaffFileAccess rosterViewerId="synthetic-dietitian" access={{viewerId:'synthetic-dietitian',viewerRole:'dietitian',canViewMedical:false,canViewNutrition:true,canPlanNutrition:true}}>
   <WellnessWorkspace clientId="synthetic-patient" mode="nutrition" initialNutritionTab="followup"/>
  </StaffFileAccess>
 </StaffAccessBoundary>:pre?<PreWorkoutReadiness ownerId="synthetic-A" onBlocked={()=>{}} disabled={false} onPending={()=>{}}/>:<WellnessWorkspace mode={new URLSearchParams(location.search).has("nutrition")?"nutrition":"recovery"} initialTab="readiness"/>}
</main></LanguageProvider>);
