"""Build a blind, private full-clip timing review kit; no external services.
Input: private spec with cases (caseId, sessionId, video, sourceSha256).
Ignore all previous labels, model results and reference timestamps.
Preview sprites are sequential indexed JPEGs, not anatomical-pixel evidence.
The unchanged original video is included for viewing at native resolution.
"""
import json,math,shutil,subprocess,sys
from pathlib import Path
from PIL import Image
from surface_dataset import sha,frame_times

TILE=4
LONG_EDGE=512
def build(specfile,media,out,*,multi_rep=False):
    spec=json.loads(Path(specfile).read_text());root=Path(media).resolve();out=Path(out).resolve()
    cases=spec.get('cases',[])
    if not 1<=len(cases)<=24 or len({c.get('sourceSha256') for c in cases})!=len(cases):raise ValueError('Invalid cases')
    if out.exists():raise ValueError('Use a new output directory')
    out.mkdir(mode=0o700,parents=True)
    clips=[]
    for i,c in enumerate(cases,1):
        name=c['video'];src=(root/name).resolve()
        if src.parent!=root or Path(name).name!=name or sha(src)!=c['sourceSha256'] or not c.get('sessionId'):raise ValueError('Source mismatch')
        t=frame_times(src);key=f'clip-{i:02d}';dest=out/key;dest.mkdir()
        video=dest/'original.mp4';shutil.copyfile(src,video)
        if sha(video)!=c['sourceSha256']:raise ValueError('Copy mismatch')
        probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height:stream_side_data=rotation','-of','json',str(src)],timeout=15))['streams'][0]
        w,h=probe['width'],probe['height']
        if abs(probe.get('side_data_list',[{}])[0].get('rotation',0))%180==90:w,h=h,w
        scale=min(1,LONG_EDGE/max(w,h));pw,ph=round(w*scale),round(h*scale)
        size=pw*ph*3
        cmd=['ffmpeg','-nostdin','-v','error','-protocol_whitelist','file,pipe','-i',str(src),'-map','0:v:0','-vf',f'scale={pw}:{ph}','-fps_mode','passthrough','-pix_fmt','rgb24','-f','rawvideo','-']
        proc=subprocess.Popen(cmd,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
        count=0;sheets=[]
        try:
            sheet=Image.new('RGB',(pw*TILE,ph*TILE))
            while True:
                raw=proc.stdout.read(size)
                if not raw:break
                if len(raw)!=size or count>=len(t):raise ValueError('Decoded frame count mismatch')
                offset=count%(TILE*TILE)
                sheet.paste(Image.frombytes('RGB',(pw,ph),raw),((offset%TILE)*pw,(offset//TILE)*ph))
                count+=1
                if count%(TILE*TILE)==0 or count==len(t):
                    file=f'sheet-{len(sheets):04d}.jpg';sheet.save(dest/file,quality=82,subsampling=2)
                    sheets.append(file);sheet=Image.new('RGB',(pw*TILE,ph*TILE))
            if proc.wait(timeout=30) or count!=len(t) or sha(src)!=c['sourceSha256']:raise ValueError('Decode/source mismatch')
        finally:
            if proc.poll() is None:proc.kill();proc.wait()
            proc.stdout.close()
        clips.append({'id':key,'sessionId':c['sessionId'],'sourceSha256':c['sourceSha256'],'sourceWidth':w,'sourceHeight':h,'previewWidth':pw,'previewHeight':ph,'times':t,'sheets':sheets,'video':key+'/original.mp4'})
    # Whitelist fields only: no previous reviews, coordinates, filenames or anchors.
    data={'schema':'dc-blind-multi-clip-kit-v1' if multi_rep else 'dc-blind-clip-kit-v1','tile':TILE,'clips':clips}
    template=Path(__file__).with_name('surface_multi_clip_review_page.html' if multi_rep else 'surface_clip_review_page.html').read_text()
    (out/'index.html').write_text(template.replace('__PRIVATE_CLIP_METADATA__',json.dumps(data,separators=(',',':')).replace('<','\\u003c')),encoding='utf8')
    (out/'manifest.json').write_text(json.dumps(data,indent=2))
    (out/'README_HE.txt').write_text('ערכת סקירה עצמאית פרטית. חלצו את כל הקבצים ופתחו index.html בדפדפן מקומי. צפו בסרטון המלא ללא תוצאות המודל. בחרו טווח פריימים קצר סביב השפל, צד אנטומי, והערכת מיקום יחסית במישור התמונה. אם מוסתר או לא ברור, בחרו לא ניתן לקבוע. יש לשמור ולייצא את כל הסקירות לפני יציאה. שני סוקרים עובדים בנפרד ואינם רואים תוצאות זה של זה. תמונות התצוגה המוקטנות משמשות לבחירת זמן; הסרטון המקורי נשמר לעיון אנטומי. אין לשלוח את הקבצים הפרטיים לשירות חיצוני. אין כאן שיפוט רשמי.\n',encoding='utf8')
    if multi_rep:
        (out/'README_HE.txt').write_text('ערכת סקירה עצמאית פרטית למספר חזרות. חלצו ופתחו index.html בדפדפן מקומי. כל סוקר צופה בסרטון המלא ומסמן כל חזרה לפי סדר התרחשותה, ללא תוצאות המודל או מספר חזרות שהוצע מראש. אפשר לתעד טווח שפל גם אם האנטומיה אינה ברורה; אין לסמן נקודות מוסתרות. אם התזמון אינו ברור, תעדו חזרה כזמן לא ברור. בסיום אשרו שכל החזרות תועדו וייצאו JSON. שני סוקרים עובדים בנפרד. אין לשלוח את החומר הפרטי לשירות חיצוני. הערכה זו אינה שיפוט רשמי.\n',encoding='utf8')
    return data
if __name__=='__main__':
    import argparse
    p=argparse.ArgumentParser();p.add_argument('specfile');p.add_argument('media');p.add_argument('out');p.add_argument('--multi-rep',action='store_true');args=p.parse_args()
    a=build(args.specfile,args.media,args.out,multi_rep=args.multi_rep);print(json.dumps({'clips':len(a['clips']),'frames':sum(len(x['times']) for x in a['clips']),'sheets':sum(len(x['sheets']) for x in a['clips'])}))
