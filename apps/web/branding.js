export {closeMenuOnEscape} from './site-menu.js';
export function renderShell(){}
export function brandLogo(){return '<strong>DAB DesignFlow</strong>';}
export function icon(){return '';}
export function finishRoute(main,path,navigated){
  document.title=(main.querySelector('h1')?.textContent || 'Synthetic evaluation')+' | DAB DesignFlow';
  if(navigated){main.focus({preventScroll:true});window.scrollTo(0,0);}
}
