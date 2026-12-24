// app/page.tsx
import Header3 from './header3';
import Layout from '../components/layout';
// import EnrollPage from '../components/enroll';
// import Team from '../components/team';
import WellnessLandingPage from '../components/video';
// import Enroll2 from '../components/courses';
import Courses from "./courses"

export default function Home() {
  return (
    <div>
      <Header3 />
      <Layout />
      {/* <EnrollPage /> */}
      <Courses />

      <WellnessLandingPage />

      
      
     

     
       
      {/* <Team /> */}
    </div>
  );
}
