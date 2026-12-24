(function(){
  "use strict";
  const THREE_URL="https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";
  const BOX_URL="https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/geometries/RoundedBoxGeometry.js";
  Promise.all([import(THREE_URL),import(BOX_URL)]).then(([THREE,boxModule])=>{
    const RoundedBoxGeometry=boxModule.RoundedBoxGeometry;
    const scene=new THREE.Scene();
    const camera=new THREE.PerspectiveCamera(38,1,.1,120);
    camera.position.set(0,11.5,8.5);
    camera.lookAt(0,0,0);
    const renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:"high-performance"});
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
    renderer.shadowMap.enabled=true;
    renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.NoToneMapping;
    renderer.setClearColor(0x000000,0);
    renderer.domElement.style.cssText="position:absolute;display:block;pointer-events:none;z-index:8;";
    const hemi=new THREE.HemisphereLight(0xe5efff,0x263044,.42);scene.add(hemi);
    const key=new THREE.DirectionalLight(0xffffff,2.1);
    key.position.set(-4,8,7);key.castShadow=true;
    key.shadow.mapSize.set(1024,1024);
    key.shadow.camera.left=-24;key.shadow.camera.right=24;
    key.shadow.camera.top=24;key.shadow.camera.bottom=-24;
    key.shadow.bias=-.0002;scene.add(key);
    const fill=new THREE.DirectionalLight(0xffffff,.42);fill.position.set(5,3,-5);scene.add(fill);
    const rim=new THREE.DirectionalLight(0xffffff,1.05);rim.position.set(0,4,-7);scene.add(rim);
    const floor=new THREE.Mesh(new THREE.PlaneGeometry(200,200),new THREE.ShadowMaterial({opacity:.2}));
    floor.rotation.x=-Math.PI/2;floor.position.y=-.012;floor.receiveShadow=true;scene.add(floor);
    const pipGeo=new THREE.SphereGeometry(.058,18,14);
    const cubeGeo=new RoundedBoxGeometry(1,1,1,5,.075);
    const faceDefs=[
      {value:1,normal:new THREE.Vector3(0,0,1),dots:[[0,0]]},
      {value:6,normal:new THREE.Vector3(0,0,-1),dots:[[-.22,-.22],[-.22,0],[-.22,.22],[.22,-.22],[.22,0],[.22,.22]]},
      {value:3,normal:new THREE.Vector3(1,0,0),dots:[[-.22,-.22],[0,0],[.22,.22]]},
      {value:4,normal:new THREE.Vector3(-1,0,0),dots:[[-.22,-.22],[-.22,.22],[.22,-.22],[.22,.22]]},
      {value:2,normal:new THREE.Vector3(0,1,0),dots:[[-.22,-.22],[.22,.22]]},
      {value:5,normal:new THREE.Vector3(0,-1,0),dots:[[-.22,-.22],[-.22,.22],[0,0],[.22,-.22],[.22,.22]]}
    ];
    const up=new THREE.Vector3(0,1,0);
    const plane=new THREE.Plane(up,0);
    const raycaster=new THREE.Raycaster();
    const ndc=new THREE.Vector2();
    const temp=new THREE.Vector3();
    const dice=[];
    for(let i=0;i<5;i++){
      const root=new THREE.Group();
      const bodyMat=new THREE.MeshPhysicalMaterial({color:0x080a0e,roughness:.42,metalness:.015,clearcoat:.72,clearcoatRoughness:.28});
      const pipMat=new THREE.MeshStandardMaterial({color:0xffffff,roughness:1,metalness:0});
      const body=new THREE.Mesh(cubeGeo,bodyMat);body.castShadow=true;body.receiveShadow=true;root.add(body);
      const pipGroups=[];
      for(const f of faceDefs){
        const face=new THREE.Group();
        face.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),f.normal);
        for(const xy of f.dots){
          const pip=new THREE.Mesh(pipGeo,pipMat);
          pip.position.set(xy[0],xy[1],.5-.012);
          pip.scale.set(1,1,.55);pip.castShadow=true;face.add(pip);
        }
        root.add(face);pipGroups.push(face);
      }
      scene.add(root);
      dice.push({root,bodyMat,pipMat,pipGroups,from:new THREE.Quaternion(),to:new THREE.Quaternion(),axis:new THREE.Vector3(1,1,0).normalize(),spins:2.6,baseY:.5,size:1,phase:0,value:2});
    }
    function orientationForTop(value){
      const face=faceDefs.find(f=>f.value===Number(value))||faceDefs[4];
      return new THREE.Quaternion().setFromUnitVectors(face.normal,up);
    }
    let currentDock=null,lastValues=[1,2,3,4,5],lastFrozen=[false,false,false,false,false],lastBlank=true,animation=null,observer=null,resizeObserver=null,raf=0;
    function setColors(d,frozen,foreign){
      d.bodyMat.color.setHex(foreign?0xc62828:(frozen?0xf4f5f7:0x080a0e));
      d.pipMat.color.setHex(foreign?0xffffff:(frozen?0x080a0e:0xffffff));
    }
    function layout(dock){
      if(!dock)return false;
      const cells=Array.from(dock.querySelectorAll(".onl-die[data-i]"));
      if(cells.length!==5)return false;
      const rects=cells.map(el=>el.getBoundingClientRect());
      if(rects.some(r=>r.width<2||r.height<2))return false;
      const dRect=dock.getBoundingClientRect();
      const minX=Math.min(...rects.map(r=>r.left)),maxX=Math.max(...rects.map(r=>r.right));
      const minY=Math.min(...rects.map(r=>r.top)),maxY=Math.max(...rects.map(r=>r.bottom));
      const pad=Math.max(60,Math.min(72,Math.min(maxX-minX,maxY-minY)*.12));
      const padTop=pad+15,padBottom=pad;
      const left=minX-dRect.left-pad,top=minY-dRect.top-padTop;
      const width=Math.max(2,maxX-minX+pad*2),height=Math.max(2,maxY-minY+padTop+padBottom);
      const isPortrait=window.innerHeight>window.innerWidth;
      const isSmallScreen=Math.min(window.innerWidth,window.innerHeight)<700;
      const tabletPortrait=isPortrait&&!isSmallScreen;
      // Tablet portrait: match the exact camera angle used by test/html-1.html.
      // Keep phone, landscape and desktop camera settings unchanged.
      if(tabletPortrait){
        const narrowViewport=window.innerWidth<600;
        camera.position.set(0,narrowViewport?14.0:12.5,narrowViewport?8.2:7.2);
        camera.lookAt(0,.35,0);
      }else{
        camera.position.set(0,11.5,8.5);
        camera.lookAt(0,0,0);
      }
      const tabletPortraitDown=new THREE.Vector3(0,-1,0).applyQuaternion(camera.quaternion);
      tabletPortraitDown.y=0;
      tabletPortraitDown.normalize();
      // Portrait reference: flat grey playing area, no shadows beneath the dice.
      renderer.shadowMap.enabled=!isPortrait;
      key.castShadow=!isPortrait;
      floor.visible=!isPortrait;
      // On a full-screen desktop, move the complete 3D dice layout down by 40 CSS pixels.
      const desktopFullscreen=!isPortrait&&!isSmallScreen&&
        (Boolean(document.fullscreenElement)||(window.screen&&window.outerHeight>=window.screen.height-2&&window.innerHeight>=window.screen.height-2));
      const windowedDesktop=!desktopFullscreen&&!isPortrait&&!isSmallScreen;
      const canvas=renderer.domElement;
      canvas.style.left=left+"px";canvas.style.top=top+"px";
      canvas.style.width=width+"px";canvas.style.height=height+"px";
      renderer.setSize(Math.round(width),Math.round(height),false);
      camera.aspect=width/height;camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
      for(let i=0;i<5;i++){
        const r=rects[i];
        ndc.x=((r.left+r.width/2-(minX-pad))/width)*2-1;
        ndc.y=-((r.top+r.height/2-(minY-padTop))/height)*2+1;
        const userAgent=navigator.userAgent||"";
        const isIPhone=/iPhone|iPod/i.test(userAgent);
        const isAndroidPhone=/Android/i.test(userAgent)&&Math.min(window.innerWidth,window.innerHeight)<700;
        const isTargetPhone=isIPhone||isAndroidPhone;
        if(isTargetPhone){
          // Tighten each neighboring gap by 5 CSS pixels, keeping the center die fixed.
          const inwardShift=[20,10,0,-10,-20][i];
          ndc.x+=inwardShift*2/width;
          ndc.y-=20/height; // move all five dice 10 CSS pixels downward
        }
        if(desktopFullscreen)ndc.y-=68/height; // 34 CSS pixels downward (raised 1px)
        else if(windowedDesktop){
          ndc.y-=80/height; // move all five dice 40 CSS pixels downward
          if(i===0||i===1)ndc.y-=10/height; // upper pair: additional 5 CSS pixels downward
          else if(i===3||i===4)ndc.y+=40/height; // lower pair: retain 20 CSS pixels upward offset
        }
        raycaster.setFromCamera(ndc,camera);
        const hit=raycaster.ray.intersectPlane(plane,temp);
        if(!hit)continue;
        const p0=temp.clone().project(camera);
        const p1=temp.clone().add(new THREE.Vector3(1,0,0)).project(camera);
        const pxPerUnit=Math.max(1,Math.abs((p1.x-p0.x)*width/2));
        const isPortrait=window.innerHeight>window.innerWidth;
        const isSmallScreen=Math.min(window.innerWidth,window.innerHeight)<700;
        // Portrait phones: fill more of each narrow cell. Landscape/desktop:
        // leave extra room around the 3D silhouette so cubes do not collide or clip.
        const fitFactor=isPortrait?(isSmallScreen?1.00:0.92):(isSmallScreen?0.76:0.66);
        const size=Math.max(.35,Math.min(2.6,Math.min(r.width,r.height)*fitFactor/pxPerUnit))*(isAndroidPhone?0.7744:(isIPhone?0.8:1));
        const d=dice[i];d.size=size;d.baseY=size/2;
        d.root.scale.setScalar(size);
        const portraitDrop=tabletPortrait?25/pxPerUnit:0;
        d.root.position.set(temp.x+tabletPortraitDown.x*portraitDrop,d.baseY,temp.z+tabletPortraitDown.z*portraitDrop);
      }
      return true;
    }
    function attach(dock){
      if(!dock)return false;
      if(renderer.domElement.parentElement!==dock)dock.appendChild(renderer.domElement);
      currentDock=dock;
      return layout(dock);
    }
    function render(){if(currentDock&&renderer.domElement.parentElement===currentDock)renderer.render(scene,camera);}
    function sync(values,frozen,isRolling,dock,blank,foreign){
      if(dock)currentDock=dock;
      if(!currentDock)currentDock=document.getElementById("onl-dice-dock");
      if(!attach(currentDock))return;
      lastValues=Array.from({length:5},(_,i)=>Number(values&&values[i])||1);
      lastFrozen=Array.from({length:5},(_,i)=>Boolean(frozen&&frozen[i]));
      lastBlank=Boolean(blank);
      for(let i=0;i<5;i++){
        const d=dice[i];d.value=lastValues[i];setColors(d,lastFrozen[i],Boolean(foreign));
        d.pipGroups.forEach(g=>g.visible=!lastBlank);
        const cell=currentDock.querySelector('.onl-die[data-i="'+i+'"]');
        const svg=cell&&cell.querySelector("svg");if(svg)svg.style.visibility="hidden";
        if(!isRolling&&!animation){
          d.root.quaternion.copy(lastBlank?new THREE.Quaternion():orientationForTop(d.value));
          d.root.position.y=d.baseY;
        }
      }
      render();
    }
    function roll(values,frozen,startedAt,duration,foreign){
      const dock=document.getElementById("onl-dice-dock");
      sync(values,frozen,true,dock,false,foreign);
      const elapsed=Math.max(0,Date.now()-Number(startedAt||Date.now()));
      const active=[];
      for(let i=0;i<5;i++){
        const d=dice[i];d.value=Number(values[i])||1;setColors(d,Boolean(frozen&&frozen[i]),Boolean(foreign));
        if(frozen&&frozen[i])continue;
        d.from.copy(d.root.quaternion);d.to.copy(orientationForTop(d.value));
        d.axis.set(Math.random()-.5,Math.random()-.1,Math.random()-.5).normalize();
        d.spins=2.2+Math.random()*1.2;d.phase=Math.random()*Math.PI*2;
        active.push(d);
      }
      animation={active,start:performance.now()-elapsed,duration:Math.max(1,Number(duration)||4000)};
      if(!raf)raf=requestAnimationFrame(frame);
    }
    function frame(now){
      raf=0;
      if(animation){
        const t=Math.max(0,Math.min(1,(now-animation.start)/animation.duration));
        const ease=t*t*(3-2*t);
        for(const d of animation.active){
          const q=new THREE.Quaternion().copy(d.from).slerp(d.to,ease);
          const spin=new THREE.Quaternion().setFromAxisAngle(d.axis,Math.PI*2*d.spins*(1-ease));
          d.root.quaternion.copy(q).multiply(spin);
          d.root.position.y=d.baseY+Math.sin(Math.PI*t)*d.size*.54;
        }
        if(t>=1){
          for(const d of animation.active){d.root.quaternion.copy(d.to);d.root.position.y=d.baseY;}
          animation=null;
        }
        render();
      }
      if(animation)raf=requestAnimationFrame(frame);
    }
    window.PokerKloo3D={sync,roll};
    window.addEventListener("resize",()=>{if(currentDock){layout(currentDock);render();}});
    if(window.ResizeObserver){
      resizeObserver=new ResizeObserver(()=>{if(currentDock){layout(currentDock);render();}});
      const existing=document.getElementById("onl-dice-dock");if(existing)resizeObserver.observe(existing);
    }
    const existing=document.getElementById("onl-dice-dock");
    if(existing)sync(lastValues,lastFrozen,false,existing,true);
  }).catch(err=>{
    console.warn("Poker KLOO 3D dice unavailable; using existing dice display.",err);
    window.PokerKloo3D=null;
  });
})();