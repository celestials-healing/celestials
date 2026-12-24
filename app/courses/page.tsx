// app/page.tsx
import Header3 from '../components/header3';
// import Layout from '../components/layout';
// import EnrollPage from '../components/enroll';
// import Team from '../components/team';
// import WellnessLandingPage from '../components/video';
// import Enroll2 from '../components/courses';
// import CourseSection from '../components/CourseSection';
import Courses from "./Courses";
import Video4 from '../components/video4';
import Faq from '../components/faq';
import Testimonial2 from '../components/testimonial2';

export default function Home() {
  return (
    <div>
      <Header3 />
      <Video4 />
      {/* <Layout /> */}
      {/* <EnrollPage /> */}
      <Courses />
      <Testimonial2 />
      {/* <WellnessLandingPage /> */}
      <Faq />
      
      
     

      
       
      {/* <Team /> */}
    </div>
  );
}
