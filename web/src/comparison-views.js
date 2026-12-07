import * as d3 from "d3";

const colors = ["#356987","#bd6a37","#32877f","#8663a3","#ac8b31","#98705f","#586971","#a35570"];
const name = v => v == null ? "Unknown" : String(v);
const numeric = new Intl.NumberFormat(undefined, {maximumSignificantDigits: 12});
const text = v => v == null ? "—" : typeof v === "number" ? numeric.format(v) : String(v);

function swatch(container, color) {
  container.append("i").attr("class", "info-swatch").style("background", color);
}

function legend(stage, scale) {
  const items = stage.append("div").attr("class", "info-legend");
  for (const category of scale.domain()) {
    const item = items.append("span");
    swatch(item, scale(category));
    item.append("span").text(name(category));
  }
}

export function groupedBars(stage, rows, {channels: {category, series, value}, labels}, attach) {
  const palette = d3.scaleOrdinal(rows.map(r => r[series]), colors);
  const lo = Math.min(0, d3.min(rows, r => r[value]));
  const hi = Math.max(0, d3.max(rows, r => r[value]));
  const scale = d3.scaleLinear([lo, lo === hi ? lo + 1 : hi], [0, 100]);
  stage.append("small").text(labels[value]);
  for (const [group, members] of d3.group(rows, r => r[category])) {
    const list = stage.append("section").attr("class", "info-ranking info-group");
    list.append("strong").text(name(group));
    for (const r of members) {
      const button = list.append("button").attr("type", "button");
      button.append("span").text(name(r[series]));
      button.append("span").attr("class", "track").append("i")
        .style("left", Math.min(scale(0), scale(r[value])) + "%")
        .style("width", Math.abs(scale(r[value])-scale(0)) + "%").style("background", palette(r[series]));
      button.append("strong").text(text(r[value]));
      attach(button.node(), r);
    }
  }
}

export function composition(stage, rows, {channels: {part, group, value}, labels}, attach) {
  const color = d3.scaleOrdinal(rows.map(r => r[part]), colors);
  for (const [key, members] of d3.group(rows, r => group ? r[group] : null)) {
    const section = stage.append("section").attr("class", "info-group");
    if (group) section.append("strong").text(name(key));
    const total = d3.sum(members, r => r[value]);
    const bar = section.append("div").attr("class","info-stack").attr("aria-hidden","true");
    const items = section.append("div").attr("class","info-legend");
    if (!total) section.append("small").text("No share available: total is zero.");
    for (const r of members) {
      const share = total ? r[value] / total : 0;
      const button = items.append("button").attr("type","button");
      swatch(button, color(r[part]));
      button.append("span").text(name(r[part]) + "  " + (total ? d3.format(".1~%")(share) : "—"));
      const control = attach(button.node(), r);
      if (share) bar.append("span").style("width", share*100+"%").style("background",color(r[part]))
        .attr("title",name(r[part]) + " · " + text(r[value]) + " " + labels[value]).on("click",control.select);
    }
  }
}

export function recordTable(stage, rows, {labels}, attach) {
  const fields = Object.keys(labels);
  const table = stage.append("div").attr("class","info-records").append("table");
  const colgroup = table.append("colgroup");
  for (const field of fields) {
    // Reserve readable line lengths for long labels in a horizontally scrollable table.
    const longText = rows.some(row => typeof row[field] === "string" && row[field].length > 45);
    colgroup.append("col").style("width", longText ? "18rem" : null);
  }
  const header = table.append("thead").append("tr");
  const body = table.append("tbody");
  let sortedBy, direction;
  const heads = header.selectAll("th").data(fields).join("th").attr("scope","col");
  heads.append("button").attr("type","button").attr("aria-label", field => labels[field]).text(field=>labels[field]).on("click",(_,field)=>{
    direction = sortedBy === field ? -direction : 1;
    sortedBy = field;
    heads.attr("aria-sort",f=>f===field ? (direction===1 ? "ascending" : "descending") : null);
    body.selectAll("tr").sort((a,b)=>{
      const x=a[field],y=b[field];
      if(x==null || y==null) return Number(x==null)-Number(y==null);
      return direction*(typeof x==="number" && typeof y==="number" ? x-y : String(x).localeCompare(String(y),undefined,{numeric:true}));
    });
  });
  for(const row of rows){
    const tr=body.append("tr").datum(row);
    for (const [index,field] of fields.entries()){
      const td=tr.append("td");
      if(index===0){
        const button=td.append("button").attr("type","button").text(text(row[field]));
        button.attr("aria-label", text(row[field]));
        attach(button.node(),row);
      } else td.text(text(row[field]));
    }
  }
}

function numericScale(values, range) {
  const [lo,hi] = d3.extent(values);
  if (lo == null) return d3.scaleLinear([0,1], range);
  const padding = lo === hi ? (Math.abs(lo)*0.05 || 1) : 0;
  return d3.scaleLinear([lo-padding,hi+padding],range).nice();
}

export function pointChart(stage, rows, {component,channels,labels}, attach) {
  const trend=component==="trend";
  const {x,series}=channels, y=trend ? channels.value : channels.y;
  const color=d3.scaleOrdinal(rows.map(r=>series ? r[series] : null),colors);
  if(series) legend(stage,color);
  const width=Math.max(240,stage.node().clientWidth),height=254;
  const left=52,right=width-16,top=16,bottom=height-37;
  const dates=trend && typeof rows[0][x]==="string";
  const xv=r=>dates ? new Date(r[x]+"T00:00:00Z") : r[x];
  let sx;
  if(dates){
    const [start,end]=d3.extent(rows,xv);
    sx=d3.scaleUtc(+start===+end ? [+start-86400000,+end+86400000] : [start,end], [left,right]);
  } else sx=numericScale(rows.map(xv),[left,right]);
  const sy=numericScale(rows.map(r=>r[y]),[bottom,top]);
  stage.append("small").text(labels[y]);
  const svg=stage.append("svg").attr("viewBox",[0,0,width,height]).attr("width","100%").attr("aria-label",labels[y]+" by "+labels[x]);
  const xAxis=d3.axisBottom(sx).ticks(Math.max(2,Math.floor(width/(dates ? 110 : 90))));
  if(dates) xAxis.tickFormat(d3.utcFormat("%Y-%m-%d"));
  else if(rows.every(r=>Number.isInteger(r[x]))) xAxis.tickValues(sx.ticks(Math.max(2,Math.floor(width/90))).filter(Number.isInteger)).tickFormat(d3.format("d"));
  svg.append("g").attr("transform",`translate(0,${bottom})`).call(xAxis);
  svg.append("g").attr("transform",`translate(${left},0)`).call(d3.axisLeft(sy).ticks(5).tickFormat(d3.format("~s")));
  svg.append("text").attr("x",(left+right)/2).attr("y",height-3).attr("text-anchor","middle").text(labels[x]);

  if(trend){
    const line=d3.line().defined(r=>r[y]!=null).x(r=>sx(xv(r))).y(r=>sy(r[y]));
    for(const [key, points] of d3.group(rows,r=>series ? r[series] : null)){
      svg.append("path").attr("d",line(d3.sort(points,xv))).attr("fill","none").attr("stroke",color(key)).attr("stroke-width",2);
    }
  }
  const positions=new Map();
  for(const [index,r] of rows.entries()){
    if(r[y]==null) continue;
    const cx=sx(xv(r)),cy=sy(r[y]),key=cx+"|"+cy;
    if(!positions.has(key)) positions.set(key,{cx,cy,indices:[]});
    positions.get(key).indices.push(index);
    svg.append("circle").attr("cx",cx).attr("cy",cy).attr("r",trend ? 3.5 : 4)
      .attr("fill",color(series ? r[series] : null)).attr("opacity",trend ? 1 : .76);
  }
  const ring=svg.append("circle").attr("r",7).attr("fill","none").attr("stroke","#203443").attr("stroke-width",2).style("display","none");
  const picker=stage.append("select").attr("class","info-point-picker").attr("aria-label","Inspect a data point");
  picker.append("option").attr("value","").attr("disabled",true).attr("selected",true).text("Inspect a data point…");
  const controls=rows.map((r,i)=>{
    const identities = trend ? [x,series] : [Object.keys(labels).find(f=>f!==x && f!==y && f!==series) || channels.id,x,y];
    const option=picker.append("option").attr("value",i).text(identities.filter(Boolean).map(f=>name(r[f])).join(" · "));
    return attach(option.node(),r);
  });
  function select(index) {
    const r=rows[index];
    picker.property("value",String(index));
    controls[index].select();
    ring.style("display",r[y]==null ? "none" : null).attr("cx",sx(xv(r))).attr("cy",r[y]==null ? 0 : sy(r[y]));
  }
  picker.on("change",()=>select(Number(picker.property("value"))));
  const sites=Array.from(positions.values());
  if(sites.length){
    const plane=d3.Delaunay.from(sites,p=>p.cx,p=>p.cy);
    svg.on("click", event=>{
      const [px,py]=d3.pointer(event,svg.node());
      const site=sites[plane.find(px,py)];
      if(Math.hypot(site.cx-px,site.cy-py)>14) return;
      const before=picker.property("value");
      const last=before==="" ? -1 : site.indices.indexOf(Number(before));
      select(site.indices[(last+1)%site.indices.length]);
    });
  }
}
