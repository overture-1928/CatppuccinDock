async function openDock(url,save){
  try {
    const u=new URL(url)
    if(!["https:","http:"].includes(u.protocol)||u.username||u.password)return
    if(save)await chrome.storage.local.set({url:u.href})
    location.replace(u.href)
  } catch {document.querySelector("input").focus()}
}
document.querySelector("form").onsubmit=e=>{e.preventDefault();openDock(document.querySelector("input").value,true)}
chrome.storage.local.get("url").then(s=>openDock(s.url,false))
