const fs=require('node:fs');
const {Resvg}=require('@resvg/resvg-js');
const source=fs.readFileSync('public/brand-icon.svg','utf8');
for(const [size,file] of [[192,'icon-192.png'],[512,'icon-512.png'],[180,'apple-touch-icon.png']]){
 const renderer=new Resvg(source,{fitTo:{mode:'width',value:size}});
 fs.writeFileSync('public/'+file,renderer.render().asPng());
}
console.log('Iconos PNG generados desde el logo original.');
