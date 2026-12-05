'use client';
import {Children,useState,type ComponentPropsWithoutRef} from 'react';
/** Delay hidden content until the first native open (including programmatic opens).
 * The first child is the visible summary; remaining children stay mounted after
 * their first open so closing the panel never destroys an in-progress edit. */
export function DeferredDetails({children,onToggle,...props}:ComponentPropsWithoutRef<'details'>){
 const [visited,setVisited]=useState(false);
 const [summary,...body]=Children.toArray(children);
 return <details {...props} onToggle={event=>{if(event.currentTarget.open)setVisited(true);onToggle?.(event);}} data-deferred-mounted={visited?'true':'false'}>{summary}{visited?body:null}</details>;
}
