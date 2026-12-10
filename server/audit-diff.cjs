function nestedDiff(before,after) {
  const changed=[];
  const pointer=(path,key)=>path+'/'+key.replaceAll('~','~0').replaceAll('/','~1');
  function walk(left,right,path){
    if(left===right)return;
    const leftObject=left!==null&&typeof left==='object';
    const rightObject=right!==null&&typeof right==='object';
    if((leftObject||rightObject)&&(!leftObject||!rightObject||Array.isArray(left)===Array.isArray(right))){
      const keys=new Set([...Object.keys(leftObject?left:{}),...Object.keys(rightObject?right:{})]);
      if(keys.size){for(const key of keys)walk(leftObject?left[key]:undefined,rightObject?right[key]:undefined,pointer(path,key));return;}
    }
    changed.push(path||'/');
  }
  walk(before,after,'');
  return changed;
}

module.exports={nestedDiff};
