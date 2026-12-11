export const DISCOVERY_GENRES = [
  {id:'isekai',label:'Isekai',tag:'Isekai'},
  {id:'high-fantasy',label:'High Fantasy',tag:'High Fantasy'},
  {id:'fantasy',label:'Fantasy',genre:'Fantasy'},
  {id:'sci-fi',label:'Sci-Fi',genre:'Sci-Fi'},
  {id:'action',label:'Action',genre:'Action'},
  {id:'adventure',label:'Adventure',genre:'Adventure'},
  {id:'romance',label:'Romance',genre:'Romance'},
  {id:'comedy',label:'Comedy',genre:'Comedy'},
  {id:'drama',label:'Drama',genre:'Drama'},
  {id:'slice-of-life',label:'Slice of Life',genre:'Slice of Life'},
  {id:'mystery',label:'Mystery',genre:'Mystery'},
  {id:'horror',label:'Horror',genre:'Horror'},
  {id:'supernatural',label:'Supernatural',genre:'Supernatural'},
  {id:'sports',label:'Sports',genre:'Sports'},
  {id:'psychological',label:'Psychological',genre:'Psychological'},
  {id:'historical',label:'Historical',tag:'Historical'},
] as const;
export const discoveryGenre = (id:string) => DISCOVERY_GENRES.find(genre=>genre.id===id);
